/**
 * Wire mappers — translate the camelCase domain read-models (@cdps/domain) into
 * the snake_case JSON shapes web-internal consumes (its lib/types.ts mirror the
 * legacy Go structs). Response mapping is the API route's job: the domain layer
 * stays camelCase, the route is the boundary. Request bodies are mapped the
 * other way inline in each route (`toInput`).
 */
// `showcase` diimpor sebagai NILAI (bukan hanya tipe): `ALASAN_KALIMAT` adalah
// tabel kalimat BI-nya, dan merakit kalimatnya di server adalah yang mencegah
// halaman menyimpan terjemahan kedua yang bisa menyimpang dari ambangnya.
import { money, showcase as coreShowcase, tz } from '@cdps/core';
import type { interview as ivcore, pdt as pdtCore } from '@cdps/core';
import type { account, activity, admin, adopsi, ads, adsriset, adsscanner, audit, auth, board, bridge, briefInherit, briefIntake, campaign, client, clientLog, clientPortal, clientPortalAuth, contract, creative, creativeQc, creativeTahap, dailyactivity, dailyops, demo, directory, finance, grokbot, health, internaltask, interview, interviewTemplate, kol, kontrak, leads, livestream, marketing, masterdeck, milestone, monitoringLaporan, msl, notification, paymenthistory, pdt, pdtWajib, performance, plan, plangate, portal, productexchange, recap, refund, renewal, req, risetAwal, sales, salesperf, scs, showcase, skuscreener, stage, storeops, strategi, task, tutupbuku, vendor } from '@cdps/domain';

/** MasterService as web-internal's `MasterService` type expects it. */
export interface MasterServiceWire {
  id: string;
  name: string;
  standard_price: string;
  commission_rule: string;
  category: string;
  unit: string;
  min_qty: string;
  pricing_mode: string;
  apply_ppn: boolean;
  frequency: string;
  price_note: string;
  description: string;
  active: boolean;
  requires_strategy_plan: boolean;
  plan_tier: string;
  /** BULAN kalender. null = layanan sekali jadi, tidak punya periode (Q5). */
  durasi_bulan: number | null;
  /** 'durasi' | 'volume' — apa yang ditambah qty yang dibeli klien (Q3). */
  qty_menambah: string;
  /** 'per_periode' | 'saat_selesai' | 'bulan_berikutnya' (D-KOM). */
  pengakuan: string;
  /** FS-6: pilihan tenor, terurut dari yang TERPENDEK. `[]` = tenor tunggal. */
  durasi_options: { durasi_bulan: number; harga: string }[];
  version_no: number;
  effective_from: string;
}

/** Maps a domain ServiceView (camelCase) to the MasterService wire shape. */
export function masterServiceToWire(v: msl.ServiceView): MasterServiceWire {
  return {
    id: v.id,
    name: v.name,
    standard_price: v.standardPrice,
    commission_rule: v.commissionRule,
    category: v.category,
    unit: v.unit,
    min_qty: v.minQty,
    pricing_mode: v.pricingMode,
    apply_ppn: v.applyPPN,
    frequency: v.frequency,
    price_note: v.priceNote,
    description: v.description,
    active: v.active,
    requires_strategy_plan: v.requiresStrategyPlan,
    plan_tier: v.planTier,
    durasi_bulan: v.durasiBulan,
    qty_menambah: v.qtyMenambah,
    pengakuan: v.pengakuan,
    durasi_options: v.durasiOptions.map((o) => ({
      durasi_bulan: o.durasiBulan,
      harga: o.harga,
    })),
    version_no: v.versionNo,
    effective_from: v.effectiveFrom,
  };
}

/**
 * Pemakaian satu id katalog per tabel snapshot (`msl.ServiceRefs`).
 *
 * `unused` DIKIRIM walau ia turunan dari keempat angkanya, dan itu disengaja:
 * layar tidak boleh menurunkan ulang aturan "boleh dihapus" dengan
 * menjumlahkan sendiri, karena tabel snapshot kelima yang lahir kelak akan
 * membuat penjumlahan di layar benar-menurut-dirinya tapi salah. Satu sumber
 * untuk aturannya (`private.master_service_refs`), satu bendera di wire.
 */
export interface ServiceRefsWire {
  services: number;
  qualified_forms: number;
  negotiation_lines: number;
  renewal_lines: number;
  unused: boolean;
}

/** msl.ServiceRefs → wire. */
export function refsToWire(r: msl.ServiceRefs): ServiceRefsWire {
  return {
    services: r.services,
    qualified_forms: r.qualifiedForms,
    negotiation_lines: r.negotiationLines,
    renewal_lines: r.renewalLines,
    unused: r.unused,
  };
}

// --- M1 Leads (contract HANDOFF_SESSION_20260719_FE_M0M1 §1/§3/§4/§5) ---

/** module1_leads.Lead subset returned by register/claim (web-internal LeadStub). */
export interface LeadStubWire {
  id: string;
  lead_name: string;
  phone_number: string;
  source: string;
  record_status: string;
}

export function leadStubToWire(l: leads.Lead): LeadStubWire {
  return {
    id: l.id,
    lead_name: l.leadName,
    phone_number: l.phoneNumber,
    source: l.source,
    record_status: l.recordStatus,
  };
}

/** module1_leads.Attempt subset returned by register/claim (web-internal AttemptStub). */
export interface AttemptStubWire {
  id: string;
  lead_id: string;
  owner_employee_id: string;
  status: string;
}

export function attemptStubToWire(a: leads.Attempt): AttemptStubWire {
  return {
    id: a.id,
    lead_id: a.leadId,
    owner_employee_id: a.owner,
    status: a.status,
  };
}

/** Sales Pool board row (web-internal PoolRow). */
export interface PoolRowWire {
  id: string;
  lead_name: string;
  phone_number: string;
  source: string;
  origin_campaign_id: string | null;
  created_at: string;
  stale: boolean;
  open_attempt_count: number;
  my_open_attempt: boolean;
  /** WEBSITE-LEAD: badge "Lead Website" (ada tanda terima form website). */
  website_lead: boolean;
}

export function poolRowToWire(r: leads.PoolBoardRow): PoolRowWire {
  return {
    id: r.id,
    lead_name: r.leadName,
    phone_number: r.phoneNumber,
    source: r.source,
    origin_campaign_id: r.originCampaignId,
    created_at: r.createdAt.toISOString(),
    stale: r.stale,
    open_attempt_count: r.openAttemptCount,
    my_open_attempt: r.myOpenAttempt,
    website_lead: r.websiteLead,
  };
}

/** Leads Database row (web-internal LeadRow). */
export interface LeadRowWire {
  id: string;
  lead_name: string;
  phone_number: string;
  email: string | null;
  source: string;
  origin_division: string;
  origin_campaign_id: string | null;
  last_touch_campaign_id: string | null;
  record_status: string;
  winning_attempt_id: string | null;
  created_at: string;
  open_attempt_count: number;
  registered_by_me: boolean;
  claimed_by_me: boolean;
  /** "Didaftarkan oleh" (issue #64 / O40) — id lalu nama tampilan pendaftar pertama. */
  created_by: string;
  created_by_nama: string;
  /** WEBSITE-LEAD: badge "Lead Website" (ada tanda terima form website). */
  website_lead: boolean;
}

export function leadRowToWire(r: leads.LeadsDbRow): LeadRowWire {
  return {
    id: r.id,
    lead_name: r.leadName,
    phone_number: r.phoneNumber,
    email: r.email,
    source: r.source,
    origin_division: r.originDivision,
    origin_campaign_id: r.originCampaignId,
    last_touch_campaign_id: r.lastTouchCampaignId,
    record_status: r.recordStatus,
    winning_attempt_id: r.winningAttemptId,
    created_at: r.createdAt.toISOString(),
    open_attempt_count: r.openAttemptCount,
    registered_by_me: r.registeredByMe,
    claimed_by_me: r.claimedByMe,
    created_by: r.createdBy,
    created_by_nama: r.createdByNama,
    website_lead: r.websiteLead,
  };
}

/** One row of the lead's attempt contest — web-internal's `LeadAttemptRow`. */
export interface LeadAttemptWire {
  id: string;
  owner_employee_id: string;
  owner_nama: string;
  status: string;
  claimed_at: string;
  /** FS-3: attempt yang ditautkan sebagai prospek bersama, atau null. */
  bersama_dengan_attempt_id: string | null;
}

/**
 * Lead detail (web-internal LeadDetail): lead core + attempt contest.
 *
 * `registered_by_me` / `claimed_by_me` are omitted alongside the rollup: they
 * answer "what is the CALLER's relation to this row" for the Lead Saya board's
 * Peran column, and the detail page already renders the full attempt contest —
 * which says who owns what by name, for everyone, not just the reader.
 */
/** WEBSITE-LEAD: asal form website (tanda terima terbaru) di detail lead. */
export interface LeadWebsiteOriginWire {
  site: string;
  sumber_form: string;
  halaman_asal: string;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  link_toko: string;
  omzet: string;
  layanan: string;
  hasil: string;
  diterima_pada: string;
  kiriman: number;
}

export interface LeadDetailWire {
  lead: Omit<LeadRowWire, 'open_attempt_count' | 'registered_by_me' | 'claimed_by_me' | 'website_lead'>;
  attempts: LeadAttemptWire[];
  /** WEBSITE-LEAD: null bila lead ini tidak berasal/tersentuh dari form website. */
  website: LeadWebsiteOriginWire | null;
}

// --- M6 Account & Service, Cluster 1 (intake & AM assignment) ---

/** module6_account.IntakeClient — one Unassigned Intake Queue row (§3 Rule 1). */
export interface IntakeClientWire {
  client_id: string;
  nama_pic: string;
  toko: string;
  kota: string;
  kategori: string;
  service_count: number;
  /** Services bought (§3 Flow 2); `[]` when none — never absent. */
  services: IntakeServiceWire[];
  released_to_account_at: string | null;
  /** LSEB-52: PIC KOL default klien; '' = belum ditugaskan (never absent). */
  assigned_kol_id: string;
  assigned_kol_nama: string;
}

/** One Service on an intake row (+ LSEB-52 PIC Advertiser default; '' = belum). */
export interface IntakeServiceWire {
  service_id: string;
  name: string;
  assigned_advertiser_id: string;
  assigned_advertiser_nama: string;
}

export function intakeClientToWire(c: account.IntakeClient): IntakeClientWire {
  return {
    client_id: c.clientId,
    nama_pic: c.namaPic,
    toko: c.toko,
    kota: c.kota,
    kategori: c.kategori,
    service_count: c.serviceCount,
    services: c.services.map((sv) => ({
      service_id: sv.serviceId,
      name: sv.name,
      assigned_advertiser_id: sv.assignedAdvertiserId,
      assigned_advertiser_nama: sv.assignedAdvertiserNama,
    })),
    released_to_account_at: c.releasedToAccountAt ? c.releasedToAccountAt.toISOString() : null,
    assigned_kol_id: c.assignedKolId,
    assigned_kol_nama: c.assignedKolNama,
  };
}

/** module6_account.AMWorkload — one AM's active-client count (§3 Rule 5). */
export interface AMWorkloadWire {
  am_employee_id: string;
  active_client_count: number;
  /** The active clients behind the count (2026-11-27) — "Beban Kerja AM" opens this list. */
  clients: AMWorkloadClientWire[];
}

/** One active client of an AM — `toko` is the client's display name, `client_id` links to `/clients/{id}`. */
export interface AMWorkloadClientWire {
  client_id: string;
  toko: string;
}

export function amWorkloadToWire(w: account.AMWorkload): AMWorkloadWire {
  return {
    am_employee_id: w.amEmployeeId,
    active_client_count: w.activeClientCount,
    clients: w.clients.map((c) => ({ client_id: c.clientId, toko: c.toko })),
  };
}

/** module6_account.Assignment — the outcome of an assign / reassign action. */
export interface AssignmentWire {
  client_id: string;
  previous_am?: string;
  assigned_am: string;
  assigned_by: string;
  reason?: string;
}

export function assignmentToWire(a: account.Assignment): AssignmentWire {
  return {
    client_id: a.clientId,
    ...(a.previousAm ? { previous_am: a.previousAm } : {}),
    assigned_am: a.assignedAm,
    assigned_by: a.assignedBy,
    ...(a.reason ? { reason: a.reason } : {}),
  };
}

/** LSEB-52 — hasil Assign Advertiser dari Antrean Intake (per layanan). */
export interface IntakeAdvertiserAssignmentWire {
  client_id: string;
  assignments: { service_id: string; previous_advertiser: string | null; assigned_advertiser: string }[];
  briefs_filled: number;
  assigned_by: string;
}

export function intakeAdvertiserAssignmentToWire(a: account.IntakeAdvertiserAssignment): IntakeAdvertiserAssignmentWire {
  return {
    client_id: a.clientId,
    assignments: a.assignments.map((x) => ({
      service_id: x.serviceId,
      previous_advertiser: x.previousAdvertiser,
      assigned_advertiser: x.assignedAdvertiser,
    })),
    briefs_filled: a.briefsFilled,
    assigned_by: a.assignedBy,
  };
}

/** Satu klien ber-AM pada daftar penugasan advertiser. */
export interface PenugasanAdvertiserWire {
  client_id: string;
  toko: string;
  nama_pic: string;
  am_nama: string;
  services: { service_id: string; name: string; assigned_advertiser_id: string; assigned_advertiser_nama: string }[];
}

export function penugasanAdvertiserToWire(k: account.PenugasanAdvertiserKlien): PenugasanAdvertiserWire {
  return {
    client_id: k.clientId, toko: k.toko, nama_pic: k.namaPic, am_nama: k.amNama,
    services: k.services.map((s) => ({
      service_id: s.serviceId, name: s.name,
      assigned_advertiser_id: s.assignedAdvertiserId, assigned_advertiser_nama: s.assignedAdvertiserNama,
    })),
  };
}

/** Satu klien yang ditugaskan ke seorang advertiser (`/ads`). */
export interface KlienAdvertiserWire {
  client_id: string;
  toko: string;
  am_nama: string;
  layanan: string[];
  advertiser_nama: string[];
  jumlah_brief: number;
  riset_shopee_terakhir: string | null;
  riset_tiktok_terakhir: string | null;
}

export function klienAdvertiserToWire(k: account.KlienAdvertiser): KlienAdvertiserWire {
  return {
    client_id: k.clientId, toko: k.toko, am_nama: k.amNama, layanan: k.layanan, advertiser_nama: k.advertiserNama,
    jumlah_brief: k.jumlahBrief, riset_shopee_terakhir: k.risetShopeeTerakhir, riset_tiktok_terakhir: k.risetTiktokTerakhir,
  };
}

/** LSEB-52 — hasil Assign KOL dari Antrean Intake (level klien). */
export interface IntakeKolAssignmentWire {
  client_id: string;
  previous_kol: string | null;
  assigned_kol: string;
  briefs_filled: number;
  assigned_by: string;
}

export function intakeKolAssignmentToWire(a: account.IntakeKolAssignment): IntakeKolAssignmentWire {
  return {
    client_id: a.clientId,
    previous_kol: a.previousKol,
    assigned_kol: a.assignedKol,
    briefs_filled: a.briefsFilled,
    assigned_by: a.assignedBy,
  };
}

// --- M6 Account & Service, Cluster 2 (Strategy & Plan) ---

/** module6_account.DivisionTask — one per-division task-satuan quota (QA revisi). */
export interface DivisionTaskWire {
  divisi: string;
  jenis: string;
  jumlah: string;
}

/**
 * module6_account.Strategy — a Strategy & Plan record (approved_by/revision_notes
 * omitempty). The structured KPI + GMV-gate + task-satuan keys (QA revisi
 * 2026-08-12) are ALWAYS present — nullable numbers are sent as explicit `null`,
 * never omitted, because a MISSING key blanks the form (O43 failure mode).
 */
export interface StrategyWire {
  id: string;
  service_id: string;
  objective: string;
  target_kpi: string;
  target_gmv: string | null;
  target_roas: string | null;
  target_ctr: string | null;
  target_cvr: string | null;
  client_target_gmv: string | null;
  gmv_adjustment_status: string;
  gmv_adjustment_reason: string | null;
  gmv_adjustment_approved_by: string | null;
  division_tasks: DivisionTaskWire[];
  divisions_involved: string[];
  planned_brief_outline: string;
  timeline_start: string;
  timeline_end: string;
  status: string;
  approved_by?: string;
  revision_notes?: string;
  revision_count: number;
  created_by: string;
  created_at: string;
}

export function strategyToWire(s: account.Strategy): StrategyWire {
  return {
    id: s.id,
    service_id: s.serviceId,
    objective: s.objective,
    target_kpi: s.targetKpi,
    target_gmv: s.targetGmv,
    target_roas: s.targetRoas,
    target_ctr: s.targetCtr,
    target_cvr: s.targetCvr,
    client_target_gmv: s.clientTargetGmv,
    gmv_adjustment_status: s.gmvAdjustmentStatus,
    gmv_adjustment_reason: s.gmvAdjustmentReason,
    gmv_adjustment_approved_by: s.gmvAdjustmentApprovedBy,
    division_tasks: s.divisionTasks.map((t) => ({ divisi: t.divisi, jenis: t.jenis, jumlah: t.jumlah })),
    divisions_involved: s.divisionsInvolved,
    planned_brief_outline: s.plannedBriefOutline,
    timeline_start: s.timelineStart,
    timeline_end: s.timelineEnd,
    status: s.status,
    ...(s.approvedBy ? { approved_by: s.approvedBy } : {}),
    ...(s.revisionNotes ? { revision_notes: s.revisionNotes } : {}),
    revision_count: s.revisionCount,
    created_by: s.createdBy,
    created_at: s.createdAt.toISOString(),
  };
}

/** module6_account.StrategyRequirement — the M6-OA-1 override outcome. */
export interface StrategyRequirementWire {
  service_id: string;
  requires_strategy_plan: boolean;
  pinned_requires_strategy_plan: boolean;
  overridden: boolean;
  set_by: string;
  reason: string;
}

export function strategyRequirementToWire(r: account.StrategyRequirement): StrategyRequirementWire {
  return {
    service_id: r.serviceId,
    requires_strategy_plan: r.requiresStrategyPlan,
    pinned_requires_strategy_plan: r.pinnedRequirement,
    overridden: r.overridden,
    set_by: r.setBy,
    reason: r.reason,
  };
}

/**
 * module6_account.ServiceQueueRow — one Service in an AM's personal queue (§3
 * Rule 4). NO key is omitted: `strategy_id`/`strategy_status` are sent as
 * explicit `null` for a Service without a Plan, because a MISSING key is the O43
 * failure mode (the page renders blank while the route answers 200), and here
 * "no Plan yet" is exactly the state the UI must react to.
 */
export interface ServiceQueueRowWire {
  service_id: string;
  client_id: string;
  toko: string;
  nama_pic: string;
  name: string;
  status: string;
  requires_strategy_plan: boolean;
  pinned_requires_strategy_plan: boolean;
  overridden: boolean;
  /** M6C: which of the three catalog tiers this Service was pinned to. */
  plan_tier: string;
  /** the recorded G-B decision, explicit null while the middle tier is unanswered. */
  gate_decision: string | null;
  /** true when the tier is `ditentukan_am` and G-B has not been answered yet. */
  plan_determination_pending: boolean;
  assigned_am_id: string | null;
  strategy_id: string | null;
  strategy_status: string | null;
  /** A-3 — the STRG- (M6A) path, explicit null when the contract carries none. */
  strategi_id: string | null;
  strategi_status: string | null;
  /** A-4 — the agreement covering this Service (O57), explicit null when none. */
  contract_id: string | null;
  brief_count: number;
  /** the client's target GMV — anchor + ±20% baseline for a new Strategy (QA revisi). */
  client_target_gmv: string | null;
  released_to_account_at: string | null;
  /** LSEB-48 — Riset Awal klien sudah disubmit (syarat Buat Strategi). */
  riset_awal_selesai: boolean;
}

export function serviceQueueRowToWire(r: account.ServiceQueueRow): ServiceQueueRowWire {
  return {
    service_id: r.serviceId,
    client_id: r.clientId,
    toko: r.toko,
    nama_pic: r.namaPic,
    name: r.name,
    status: r.status,
    requires_strategy_plan: r.requiresStrategyPlan,
    pinned_requires_strategy_plan: r.pinnedRequiresStrategyPlan,
    overridden: r.overridden,
    plan_tier: r.planTier,
    gate_decision: r.gateDecision,
    plan_determination_pending: r.planDeterminationPending,
    assigned_am_id: r.assignedAmId,
    strategy_id: r.strategyId,
    strategy_status: r.strategyStatus,
    strategi_id: r.strategiId,
    strategi_status: r.strategiStatus,
    contract_id: r.contractId,
    brief_count: r.briefCount,
    client_target_gmv: r.clientTargetGmv,
    released_to_account_at: r.releasedToAccountAt ? r.releasedToAccountAt.toISOString() : null,
    riset_awal_selesai: r.risetAwalSelesai,
  };
}

/** Request body → StrategyInput (snake_case wire → camelCase domain). */
export function toStrategyInput(b: {
  objective?: string;
  target_kpi?: string;
  target_gmv?: string | null;
  target_roas?: string | null;
  target_ctr?: string | null;
  target_cvr?: string | null;
  gmv_adjustment_reason?: string | null;
  division_tasks?: { divisi?: string; jenis?: string; jumlah?: string }[];
  divisions_involved?: string[];
  planned_brief_outline?: string;
  timeline_start?: string;
  timeline_end?: string;
}): account.StrategyInput {
  return {
    objective: b.objective ?? '',
    targetKpi: b.target_kpi ?? '',
    targetGmv: b.target_gmv ?? null,
    targetRoas: b.target_roas ?? null,
    targetCtr: b.target_ctr ?? null,
    targetCvr: b.target_cvr ?? null,
    gmvAdjustmentReason: b.gmv_adjustment_reason ?? null,
    divisionTasks: (b.division_tasks ?? []).map((t) => ({
      divisi: t.divisi ?? '', jenis: t.jenis ?? '', jumlah: t.jumlah ?? '',
    })),
    divisionsInvolved: b.divisions_involved ?? [],
    plannedBriefOutline: b.planned_brief_outline ?? '',
    timelineStart: b.timeline_start ?? '',
    timelineEnd: b.timeline_end ?? '',
  };
}

/** GET /account/strategy-reviews row — the "Perlu Persetujuan Saya" Strategi queue. */
export interface PendingStrategyReviewWire {
  strategy_id: string;
  service_id: string;
  client_id: string;
  toko: string;
  nama_pic: string;
  status: string;
  gmv_adjustment_status: string;
  created_by: string;
  created_by_nama: string;
  created_at: string;
}

export function pendingStrategyReviewToWire(r: account.PendingStrategyReview): PendingStrategyReviewWire {
  return {
    strategy_id: r.strategyId, service_id: r.serviceId, client_id: r.clientId, toko: r.toko, nama_pic: r.namaPic,
    status: r.status, gmv_adjustment_status: r.gmvAdjustmentStatus,
    created_by: r.createdBy, created_by_nama: r.createdByNama, created_at: r.createdAt.toISOString(),
  };
}

// --- M6 Account & Service, Cluster 3 (Briefs) ---

/** module6_account.Brief — a Brief record (path-dependent + recurring fields omitempty). */
export interface BriefWire {
  id: string;
  service_id: string;
  strategy_id?: string;
  assigned_division: string;
  assigned_pic?: string;
  deliverable_type: string;
  quantity_target: number;
  due_date: string;
  priority: string;
  recurring: boolean;
  recurring_frequency?: string;
  recurring_count?: number;
  recurring_end_date?: string;
  instructions?: string;
  reference_attachments?: string;
  title: string;
  status: string;
  revision_count: number;
  revision_flagged: boolean;
  created_by: string;
  created_at: string;
  // M16 — nol omitempty di sini (aturan rumah wire.ts): kunci yang HILANG lebih
  // berbahaya daripada null. `null` untuk divisi tanpa pipeline (Rule 12).
  stage_pipeline_code: string | null;
  production_stage: string | null;
  // Feedback OD 2026-09-07 Creative #3 — identitas klien + PIC pada SETIAP baca
  // Brief. Nol omitempty, sengaja: `''` dikirim eksplisit ketika Brief belum
  // punya PIC. Sebuah kunci yang hilang membuat kolomnya `undefined` di FE dan
  // halamannya kosong walau route menjawab 200 (kelas O43) — sedangkan `''`
  // terbaca sebagai "belum ada" dan bisa dirender jadi `—`.
  client_id: string;
  client_nama: string;
  assigned_pic_nama: string;
  // A-req-1/A-req-2 — jendela campaign, budget, dan penunjuk Brief Creative
  // sumber. Nol omitempty, alasan yang sama dengan blok di atas: `''`/`null`
  // eksplisit terbaca sebagai "belum diisi", kunci yang hilang jadi `undefined`
  // dan halamannya kosong walau route menjawab 200.
  tanggal_mulai: string;
  tanggal_akhir: string;
  budget: string | null;
  source_creative_brief_id: string | null;
  /** LSEB-28 — Jenis Kebutuhan Creative (`script` | `content_idea`); `null` = Brief lama / divisi lain. */
  creative_need_type: string | null;
  /** A-req-3 — jumlah unit kerja anak; 0 untuk divisi tanpa tabel anak. */
  jumlah_anak: number;
  /** BRIEF-KEMBALI-SIKLUS — menunggu | diterima | dikembalikan (= HOLD, menunggu revisi AM). */
  intake_state: string;
  /** Link hasil pengerjaan Brief-as-task (2026-12-16); `null` = belum ada. */
  output_link: string | null;
}

export function briefToWire(b: account.Brief): BriefWire {
  return {
    id: b.id,
    service_id: b.serviceId,
    ...(b.strategyId ? { strategy_id: b.strategyId } : {}),
    assigned_division: b.assignedDivision,
    ...(b.assignedPic ? { assigned_pic: b.assignedPic } : {}),
    deliverable_type: b.deliverableType,
    quantity_target: b.quantityTarget,
    due_date: b.dueDate,
    priority: b.priority,
    recurring: b.recurring,
    ...(b.recurringFrequency ? { recurring_frequency: b.recurringFrequency } : {}),
    ...(b.recurringCount ? { recurring_count: b.recurringCount } : {}),
    ...(b.recurringEndDate ? { recurring_end_date: b.recurringEndDate } : {}),
    ...(b.instructions ? { instructions: b.instructions } : {}),
    ...(b.referenceAttachments ? { reference_attachments: b.referenceAttachments } : {}),
    title: b.title,
    status: b.status,
    revision_count: b.revisionCount,
    revision_flagged: b.revisionFlagged,
    created_by: b.createdBy,
    created_at: b.createdAt.toISOString(),
    stage_pipeline_code: b.stagePipelineCode,
    production_stage: b.productionStage,
    client_id: b.clientId,
    client_nama: b.clientNama,
    assigned_pic_nama: b.assignedPicNama,
    // ANCHOR-WIRE-DELIVERY (F-1) — titik sisip field wire Jalur B (Delivery:
    // Creative/Ads/KOL/tasks). Tambahkan field Brief baru DI SINI, bukan di
    // tengah blok di atas: anchor Jalur A ada di TransactionWire, ~2.400 baris
    // jauhnya, supaya dua jalur tidak pernah menyunting hunk yang sama.
    // Aturannya tetap: nol omitempty, kirim `null`/`''` eksplisit.
    tanggal_mulai: b.tanggalMulai,
    tanggal_akhir: b.tanggalAkhir,
    budget: b.budget,
    source_creative_brief_id: b.sourceCreativeBriefId,
    creative_need_type: b.creativeNeedType,
    jumlah_anak: b.jumlahAnak,
    intake_state: b.intakeState,
    output_link: b.outputLink,
  };
}

/**
 * task.BriefRollupDiagnosis → wire (B-1a — kenapa Brief ini belum bergerak).
 *
 * SEMUA kunci selalu dikirim, termasuk `blocker` saat nilainya `'selesai'`:
 * kunci yang HILANG lebih berbahaya daripada `null` (CLAUDE.md), dan halaman
 * yang harus membedakan "tidak ada penghalang" dari "diagnosisnya tidak
 * terbaca" tidak boleh menebaknya dari absennya sebuah kunci.
 */
export interface BriefRollupDiagnosisWire {
  brief_id: string;
  status: string;
  created: number;
  target: number;
  done: number;
  blocker: string;
  rollup_target: string;
}

export function briefRollupDiagnosisToWire(d: task.BriefRollupDiagnosis): BriefRollupDiagnosisWire {
  return {
    brief_id: d.briefId,
    status: d.status,
    created: d.created,
    target: d.target,
    done: d.done,
    blocker: d.blocker,
    rollup_target: d.rollupTarget,
  };
}

/** Request body → BriefInput (snake_case wire → camelCase domain). */
export function toBriefInput(b: {
  title?: string;
  strategy_id?: string;
  assigned_division?: string;
  assigned_pic?: string;
  deliverable_type?: string;
  quantity_target?: number;
  due_date?: string;
  priority?: string;
  recurring?: boolean;
  recurring_frequency?: string;
  recurring_count?: number;
  recurring_end_date?: string;
  instructions?: string;
  reference_attachments?: string;
  is_addendum?: boolean;
  tanggal_mulai?: string;
  tanggal_akhir?: string;
  budget?: string | null;
  source_creative_brief_id?: string | null;
  creative_need_type?: string | null;
}): account.BriefInput {
  return {
    title: b.title ?? '',
    strategyId: b.strategy_id ?? '',
    assignedDivision: b.assigned_division ?? '',
    assignedPic: b.assigned_pic ?? '',
    deliverableType: b.deliverable_type ?? '',
    quantityTarget: b.quantity_target ?? 0,
    dueDate: b.due_date ?? '',
    priority: b.priority ?? '',
    recurring: b.recurring === true,
    recurringFrequency: b.recurring_frequency ?? '',
    recurringCount: b.recurring_count ?? 0,
    recurringEndDate: b.recurring_end_date ?? '',
    instructions: b.instructions ?? '',
    referenceAttachments: b.reference_attachments ?? '',
    isAddendum: b.is_addendum === true,
    // A-req-1/A-req-2 — diteruskan apa adanya; `''`/`null` berarti "tidak
    // diisi", dan `validateBrief` yang memutuskan apakah itu sah.
    tanggalMulai: b.tanggal_mulai ?? '',
    tanggalAkhir: b.tanggal_akhir ?? '',
    budget: b.budget ?? null,
    sourceCreativeBriefId: b.source_creative_brief_id ?? null,
    creativeNeedType: b.creative_need_type ?? null,
  };
}

// --- M6 Account & Service, Cluster 4b (Complaints) ---

/** module6_account.Complaint — a Complaint record (related_ref/assigned_to/resolution_notes omitempty). */
export interface ComplaintWire {
  id: string;
  client_id: string;
  related_ref?: string;
  source: string;
  description: string;
  severity: string;
  status: string;
  assigned_to?: string;
  resolution_notes?: string;
  created_by: string;
  created_at: string;
}

export function complaintToWire(c: account.Complaint): ComplaintWire {
  return {
    id: c.id,
    client_id: c.clientId,
    ...(c.relatedRef ? { related_ref: c.relatedRef } : {}),
    source: c.source,
    description: c.description,
    severity: c.severity,
    status: c.status,
    ...(c.assignedTo ? { assigned_to: c.assignedTo } : {}),
    ...(c.resolutionNotes ? { resolution_notes: c.resolutionNotes } : {}),
    created_by: c.createdBy,
    created_at: c.createdAt.toISOString(),
  };
}

/** Request body → ComplaintInput (snake_case wire → camelCase domain). */
export function toComplaintInput(b: { description?: string; severity?: string; related_ref?: string }): account.ComplaintInput {
  return {
    description: b.description ?? '',
    severity: b.severity ?? '',
    relatedRef: b.related_ref ?? '',
  };
}

export function leadDetailToWire(d: leads.LeadDetailView): LeadDetailWire {
  const l = d.lead;
  return {
    lead: {
      id: l.id,
      lead_name: l.leadName,
      phone_number: l.phoneNumber,
      email: l.email,
      source: l.source,
      origin_division: l.originDivision,
      origin_campaign_id: l.originCampaignId,
      last_touch_campaign_id: l.lastTouchCampaignId,
      record_status: l.recordStatus,
      winning_attempt_id: l.winningAttemptId,
      created_at: l.createdAt.toISOString(),
      created_by: l.createdBy,
      created_by_nama: l.createdByNama,
    },
    attempts: d.attempts.map((a) => ({
      id: a.id,
      owner_employee_id: a.ownerEmployeeId,
      owner_nama: a.ownerNama,
      bersama_dengan_attempt_id: a.bersamaDenganAttemptId,
      status: a.status,
      claimed_at: a.claimedAt.toISOString(),
    })),
    website: d.website === null ? null : {
      site: d.website.site,
      sumber_form: d.website.sumberForm,
      halaman_asal: d.website.halamanAsal,
      utm_source: d.website.utmSource,
      utm_medium: d.website.utmMedium,
      utm_campaign: d.website.utmCampaign,
      link_toko: d.website.linkToko,
      omzet: d.website.omzet,
      layanan: d.website.layanan,
      hasil: d.website.hasil,
      diterima_pada: d.website.diterimaPada.toISOString(),
      kiriman: d.website.kiriman,
    },
  };
}

/** A lead delete request as raised (POST) — no lead join yet. */
export interface DeleteRequestWire {
  id: string;
  lead_id: string;
  reason: string;
  status: string;
  decision_note: string;
  requested_by: string;
  resolved_by: string;
  resolved_at: string | null;
  created_at: string;
}

export function deleteRequestToWire(r: leads.DeleteRequest): DeleteRequestWire {
  return {
    id: r.id,
    lead_id: r.leadId,
    reason: r.reason,
    status: r.status,
    decision_note: r.decisionNote,
    requested_by: r.requestedBy,
    resolved_by: r.resolvedBy,
    resolved_at: r.resolvedAt ? r.resolvedAt.toISOString() : null,
    created_at: r.createdAt.toISOString(),
  };
}

/** One row of the Head's delete-ACC queue — the request joined to its lead. */
export interface DeleteRequestQueueRowWire extends DeleteRequestWire {
  lead_name: string;
  phone_number: string;
  record_status: string;
  origin_division: string;
  requested_by_nama: string;
  resolved_by_nama: string;
}

export function deleteRequestQueueRowToWire(r: leads.DeleteRequestQueueRow): DeleteRequestQueueRowWire {
  return {
    ...deleteRequestToWire(r),
    lead_name: r.leadName,
    phone_number: r.phoneNumber,
    record_status: r.recordStatus,
    origin_division: r.originDivision,
    requested_by_nama: r.requestedByNama,
    resolved_by_nama: r.resolvedByNama,
  };
}

// --- M12 Task Execution ---

/** module12_task.Metrics — the recompute-from-log Task metrics (§5.1). The
 *  asset-only revision-SLA fields are always null / "N/A" for a Brief-as-task. */
export interface MetricsWire {
  brief_id: string;
  status: string;
  sla_target_hours: number | null;
  turnaround_hours: number | null;
  revision_turnaround_hours: number | null;
  speed_score_pct: number | null;
  speed_score_display: string;
  revision_sla_target_hours: number | null;
  revision_speed_score_pct: number | null;
  revision_speed_score_display: string;
  revision_count: number;
  revision_flagged: boolean;
  approved_at: string | null;
  approved_period_wib: string;
  // M16 §6/LT-30 — AM review latency, split out of turnaround_hours (which
  // stays UNCHANGED above for historical-reproducibility, PRD §6.3).
  turnaround_kerja_hours: number | null;
  waktu_am_belum_buka_hours: number | null;
  waktu_am_review_hours: number | null;
  // M16 §6.2/LT-31 — Speed Score computed off turnaround_kerja_hours; the M14
  // division components read THIS from now on. speed_score_pct/display above
  // stay on the old turnaround_hours basis (side-by-side display, PRD §6.3).
  speed_score_kerja_pct: number | null;
  speed_score_kerja_display: string;
}

export function metricsToWire(m: task.Metrics): MetricsWire {
  return {
    brief_id: m.briefId,
    status: m.status,
    sla_target_hours: m.slaTargetHours,
    turnaround_hours: m.turnaroundHours,
    revision_turnaround_hours: m.revisionTurnaroundHours,
    speed_score_pct: m.speedScorePct,
    speed_score_display: m.speedScoreDisplay,
    // Populated for a Creative Asset (M7-OA-3); always null / "N/A" for a Brief-as-task.
    revision_sla_target_hours: m.revisionSlaTargetHours,
    revision_speed_score_pct: m.revisionSpeedScorePct,
    revision_speed_score_display: m.revisionSpeedScoreDisplay,
    revision_count: m.revisionCount,
    revision_flagged: m.revisionFlagged,
    approved_at: m.approvedAt ? m.approvedAt.toISOString() : null,
    approved_period_wib: m.approvedPeriodWib,
    turnaround_kerja_hours: m.turnaroundKerjaHours,
    waktu_am_belum_buka_hours: m.waktuAmBelumBukaHours,
    waktu_am_review_hours: m.waktuAmReviewHours,
    speed_score_kerja_pct: m.speedScoreKerjaPct,
    speed_score_kerja_display: m.speedScoreKerjaDisplay,
  };
}

/** module12_task.BlockRequest — returned by the block-request POST edge. */
export interface BlockRequestWire {
  id: string;
  entity_id: string;
  reason: string;
  status: string;
  requested_by: string;
  resolved_by: string | null;
  resolved_at: string | null;
  created_at: string;
}

export function blockRequestToWire(b: task.BlockRequest): BlockRequestWire {
  return {
    id: b.id,
    entity_id: b.entityId,
    reason: b.reason,
    status: b.status,
    requested_by: b.requestedBy,
    resolved_by: b.resolvedBy,
    resolved_at: b.resolvedAt ? b.resolvedAt.toISOString() : null,
    created_at: b.createdAt.toISOString(),
  };
}

/**
 * module12_task.PendingBlockRequest — one open request in the SPV/Lead queue.
 * `toko`/`requested_by_nama` (2026-08-31, "Perlu Persetujuan Saya") let the
 * combined approval inbox show a client name instead of a bare id — additive,
 * `/portal/team`'s `block_queue` gets them too.
 */
export interface PendingBlockRequestWire {
  id: string;
  source: string;
  entity_id: string;
  division: string;
  client_id: string;
  toko: string;
  reason: string;
  requested_by: string;
  requested_by_nama: string;
  created_at: string;
}

export function pendingBlockRequestToWire(b: task.PendingBlockRequest): PendingBlockRequestWire {
  return {
    id: b.id,
    source: b.source,
    entity_id: b.entityId,
    division: b.division,
    client_id: b.clientId,
    toko: b.toko,
    reason: b.reason,
    requested_by: b.requestedBy,
    requested_by_nama: b.requestedByNama,
    created_at: b.createdAt.toISOString(),
  };
}

// --- M7 Creative (Asset) ---

/** module7_creative.Asset — one Asset record (nullable numeric fields omitempty). */
export interface AssetWire {
  id: string;
  brief_id: string;
  asset_type: string;
  sequence_no: number;
  assigned_pic?: string;
  output_link?: string;
  status: string;
  sla_target_hours?: number;
  revision_sla_target_hours?: number;
  hours_logged?: number;
  attributed_gmv?: number;
  revision_count: number;
  revision_flagged: boolean;
  created_by: string;
  created_at: string;
}

/** creative.MyAssetQueueItem → wire (M7 §3 Rule 2 personal Asset queue). */
export interface MyAssetQueueItemWire {
  id: string;
  brief_id: string;
  brief_title: string;
  service_id: string;
  client_id: string;
  client_name: string;
  asset_type: string;
  sequence_no: number;
  status: string;
  priority: string;
  /** Due date EFEKTIF untuk PIC: due date khusus PIC bila ada, kalau tidak Due Date Brief. */
  due_date: string | null;
  brief_due_date: string | null;
  pic_due_date: string | null;
  pic_instruksi: string | null;
  sla_target_hours: number | null;
  revision_sla_target_hours: number | null;
  created_at: string;
}

export function myAssetQueueItemToWire(a: creative.MyAssetQueueItem): MyAssetQueueItemWire {
  return {
    id: a.id,
    brief_id: a.briefId,
    brief_title: a.briefTitle,
    service_id: a.serviceId,
    client_id: a.clientId,
    client_name: a.clientName,
    asset_type: a.assetType,
    sequence_no: a.sequenceNo,
    status: a.status,
    priority: a.priority,
    due_date: a.dueDate,
    brief_due_date: a.briefDueDate,
    pic_due_date: a.picDueDate,
    pic_instruksi: a.picInstruksi,
    sla_target_hours: a.slaTargetHours,
    revision_sla_target_hours: a.revisionSlaHours,
    created_at: a.createdAt.toISOString(),
  };
}

/**
 * creative.ClientAssetOption → wire (B-5 / K-3 — the Ads Asset picker).
 *
 * ⚠️ NOTE FOR THE F-MERGE: Jalur B put this here, ~350 lines below `BriefWire`
 * and ~2000 above `TransactionWire`, precisely so it sits nowhere near either
 * F-1 insertion point. It is a Jalur-B addition to an F-owned file — recorded in
 * `docs/handoff/HANDOFF_FEEDBACK_OD_JALUR_B.md` rather than negotiated, since a
 * route that returns a raw domain object is an O43-class bug (page blank, route
 * answers 200).
 *
 * `approved_at` is sent as an explicit `null`, never omitted: a MISSING key is
 * more dangerous than a null one (CLAUDE.md).
 */
export interface ClientAssetOptionWire {
  id: string;
  brief_id: string;
  brief_title: string;
  asset_type: string;
  sequence_no: number;
  output_link: string;
  approved_at: string | null;
}

export function clientAssetOptionToWire(a: creative.ClientAssetOption): ClientAssetOptionWire {
  return {
    id: a.id,
    brief_id: a.briefId,
    brief_title: a.briefTitle,
    asset_type: a.assetType,
    sequence_no: a.sequenceNo,
    output_link: a.outputLink,
    approved_at: a.approvedAt === null ? null : a.approvedAt.toISOString(),
  };
}

export function assetToWire(a: creative.Asset): AssetWire {
  return {
    id: a.id,
    brief_id: a.briefId,
    asset_type: a.assetType,
    sequence_no: a.sequenceNo,
    ...(a.assignedPic ? { assigned_pic: a.assignedPic } : {}),
    ...(a.outputLink ? { output_link: a.outputLink } : {}),
    status: a.status,
    ...(a.slaTargetHours !== null ? { sla_target_hours: a.slaTargetHours } : {}),
    ...(a.revisionSlaHours !== null ? { revision_sla_target_hours: a.revisionSlaHours } : {}),
    ...(a.hoursLogged !== null ? { hours_logged: a.hoursLogged } : {}),
    ...(a.attributedGmv !== null ? { attributed_gmv: a.attributedGmv } : {}),
    revision_count: a.revisionCount,
    revision_flagged: a.revisionFlagged,
    created_by: a.createdBy,
    created_at: a.createdAt.toISOString(),
  };
}

/** Request body → AssetInput (snake_case wire → camelCase domain). */
export function toAssetInput(b: { sequence_no?: number; assigned_pic?: string }): creative.AssetInput {
  return { sequenceNo: b.sequence_no ?? 0, assignedPic: b.assigned_pic ?? '' };
}

/** One fan-out line on the wire: how many units to which PIC (M7 §3 Rule 4). */
export interface AssetAssignmentWire {
  assigned_pic?: string;
  quantity?: number;
  /** Instruksi khusus PIC baris ini (opsional, Leader saja). */
  instruksi?: string | null;
  /** Due date khusus PIC baris ini, YYYY-MM-DD (opsional, Leader saja). */
  due_date?: string | null;
}

/**
 * Request body → AssetAssignment[] (fan-out batch). A missing/garbage quantity is
 * carried through as NaN so the domain answers its own BI message rather than
 * having the shape silently degrade into a valid, differently-sized request.
 */
export function toAssetAssignments(rows: AssetAssignmentWire[] | undefined): creative.AssetAssignment[] {
  return (rows ?? []).map((r) => ({
    assignedPic: r.assigned_pic ?? '',
    quantity: Number(r.quantity ?? NaN),
    // Absent keys stay `undefined` = "do not touch this PIC's existing note".
    ...(r.instruksi !== undefined ? { instruksi: r.instruksi } : {}),
    ...(r.due_date !== undefined ? { dueDate: r.due_date } : {}),
  }));
}

/**
 * Instruksi + due date per PIC (M7, permintaan Creative 2026-11-19) —
 * GET/PUT /briefs/{id}/pic-instruksi. Setiap kunci SELALU dikirim (null
 * eksplisit), aturan O43.
 */
export interface PicInstruksiWire {
  brief_id: string;
  pic_employee_id: string;
  pic_nama: string;
  instruksi: string | null;
  pic_due_date: string | null;
  brief_due_date: string | null;
  due_date: string | null;
  updated_by: string;
  updated_at: string;
}

export function picInstruksiToWire(r: creative.PicInstruksi): PicInstruksiWire {
  return {
    brief_id: r.briefId,
    pic_employee_id: r.picEmployeeId,
    pic_nama: r.picNama,
    instruksi: r.instruksi,
    pic_due_date: r.picDueDate,
    brief_due_date: r.briefDueDate,
    due_date: r.dueDate,
    updated_by: r.updatedBy,
    updated_at: r.updatedAt.toISOString(),
  };
}

/** Request body PUT /briefs/{id}/pic-instruksi. */
export interface PicInstruksiBody {
  pic_employee_id?: string;
  instruksi?: string | null;
  due_date?: string | null;
}

export function toPicInstruksiInput(b: PicInstruksiBody): creative.PicInstruksiInput {
  return { picEmployeeId: b.pic_employee_id ?? '', instruksi: b.instruksi ?? null, dueDate: b.due_date ?? null };
}

// --- C2 (Revisi Sales/Creative/Performa) — bulk submit/start/review/approve. ---

/** One requested line on the wire: an Asset id + (submit only) its output link. */
export interface AssetExecLineWire {
  asset_id?: string;
  output_link?: string;
}

/** Request body → AssetExecLine[]. A missing/blank asset_id is carried through
 *  (not filtered out) so the domain's own MSG_ASSET_NOT_FOUND answers it, same
 *  reasoning as toAssetAssignments' NaN quantity. */
export function toAssetExecLines(rows: AssetExecLineWire[] | undefined): task.AssetExecLine[] {
  return (rows ?? []).map((r) => ({ assetId: r.asset_id ?? '', outputLink: r.output_link }));
}

/** One row's verdict in a batch report. Every key ALWAYS present, explicit
 *  values ('' / 0, never omitted) — deliberately NOT `assetToWire`'s
 *  spread-conditional style (O43): a batch report is read for exactly the
 *  rejected rows, and a missing key there is a silent "everything is fine". */
export interface AssetExecRowResultWire {
  row_number: number;
  asset_id: string;
  sequence_no: number;
  applied: boolean;
  from_status: string;
  to_status: string;
  reason: string;
}

export function assetExecRowResultToWire(r: task.AssetExecRowResult): AssetExecRowResultWire {
  return {
    row_number: r.rowNumber,
    asset_id: r.assetId,
    sequence_no: r.sequenceNo,
    applied: r.applied,
    from_status: r.fromStatus,
    to_status: r.toStatus,
    reason: r.reason,
  };
}

/** The full report of one submit-batch/start-batch/review-batch/approve-batch call. */
export interface AssetExecBatchReportWire {
  applied: number;
  rejected: number;
  brief_id: string;
  brief_status: string;
  rows: AssetExecRowResultWire[];
  rejections: AssetExecRowResultWire[];
}

export function assetExecBatchReportToWire(r: task.AssetExecBatchReport): AssetExecBatchReportWire {
  return {
    applied: r.applied,
    rejected: r.rejected,
    brief_id: r.briefId,
    brief_status: r.briefStatus,
    rows: r.rows.map(assetExecRowResultToWire),
    rejections: r.rejections.map(assetExecRowResultToWire),
  };
}

// --- PR-A (2026-11-24) — rantai QC Creative SMO → AM → Store Ops. ---

/** Satu baris permintaan QC massal: aset + catatan (opsional; wajib saat revisi). */
export interface QcBarisWire {
  asset_id?: string;
  catatan?: string;
}

/** Request body → QcBarisInput[]. asset_id kosong dibawa apa adanya supaya domain menjawab MSG_ASSET_NOT_FOUND. */
export function toQcBaris(rows: QcBarisWire[] | undefined): creative.QcBarisInput[] {
  return (rows ?? []).map((r) => ({ assetId: r.asset_id ?? '', catatan: r.catatan ?? '' }));
}

/** GET /creative/qc-queue — satu baris antrean QC SMO. Semua kunci selalu dikirim (O43). */
export interface SmoQcItemWire {
  asset_id: string;
  brief_id: string;
  brief_title: string;
  client_id: string;
  client_nama: string;
  asset_type: string;
  sequence_no: number;
  assigned_pic: string;
  pic_nama: string;
  output_link: string;
  submitted_at: string | null;
  pernah_dikembalikan: number;
}

export function smoQcItemToWire(r: creativeQc.SmoQcItem): SmoQcItemWire {
  return {
    asset_id: r.assetId, brief_id: r.briefId, brief_title: r.briefTitle, client_id: r.clientId,
    client_nama: r.clientNama, asset_type: r.assetType, sequence_no: r.sequenceNo, assigned_pic: r.assignedPic,
    pic_nama: r.picNama, output_link: r.outputLink,
    submitted_at: r.submittedAt === null ? null : r.submittedAt.toISOString(),
    pernah_dikembalikan: r.pernahDikembalikan,
  };
}

export interface SmoQcQueueWire {
  data: SmoQcItemWire[];
  menunggu: number;
  lolos_hari_ini: number;
  revisi_hari_ini: number;
}

export function smoQcQueueToWire(q: creativeQc.SmoQcQueue): SmoQcQueueWire {
  return { data: q.items.map(smoQcItemToWire), menunggu: q.menunggu, lolos_hari_ini: q.lolosHariIni, revisi_hari_ini: q.revisiHariIni };
}

/** GET /store-ops/qc-queue — satu aset yang menunggu QC Store Operation. */
export interface StoreOpsQcItemWire {
  asset_id: string;
  sequence_no: number;
  asset_type: string;
  output_link: string;
  status: string;
  brief_id: string;
  brief_title: string;
  deliverable_type: string;
  quantity_target: number;
  brief_instruksi: string;
  brief_referensi: string;
  brief_due_date: string | null;
  client_id: string;
  client_nama: string;
  diteruskan_at: string;
  am_id: string;
  am_nama: string;
  catatan_am: string | null;
  ditugaskan_ke: string | null;
  ditugaskan_nama: string | null;
}

export function storeOpsQcItemToWire(r: creativeQc.StoreOpsQcItem): StoreOpsQcItemWire {
  return {
    asset_id: r.assetId, sequence_no: r.sequenceNo, asset_type: r.assetType, output_link: r.outputLink,
    status: r.status, brief_id: r.briefId, brief_title: r.briefTitle, deliverable_type: r.deliverableType,
    quantity_target: r.quantityTarget, brief_instruksi: r.briefInstruksi, brief_referensi: r.briefReferensi,
    brief_due_date: r.briefDueDate, client_id: r.clientId, client_nama: r.clientNama,
    diteruskan_at: r.diteruskanAt.toISOString(), am_id: r.amId, am_nama: r.amNama, catatan_am: r.catatanAm,
    ditugaskan_ke: r.ditugaskanKe, ditugaskan_nama: r.ditugaskanNama,
  };
}

/** GET /creative/revisi-queue — antrean Leader "Revisi — tentukan PIC". */
export interface RevisiItemWire {
  asset_id: string;
  sequence_no: number;
  asset_type: string;
  brief_id: string;
  brief_title: string;
  client_id: string;
  client_nama: string;
  assigned_pic: string;
  pic_nama: string;
  asal: string;
  catatan: string | null;
  output_link_sebelumnya: string | null;
  dikembalikan_oleh: string;
  dikembalikan_oleh_nama: string;
  dikembalikan_at: string | null;
}

export function revisiItemToWire(r: creativeQc.RevisiItem): RevisiItemWire {
  return {
    asset_id: r.assetId, sequence_no: r.sequenceNo, asset_type: r.assetType, brief_id: r.briefId,
    brief_title: r.briefTitle, client_id: r.clientId, client_nama: r.clientNama, assigned_pic: r.assignedPic,
    pic_nama: r.picNama, asal: r.asal, catatan: r.catatan, output_link_sebelumnya: r.outputLinkSebelumnya,
    dikembalikan_oleh: r.dikembalikanOleh, dikembalikan_oleh_nama: r.dikembalikanOlehNama,
    dikembalikan_at: r.dikembalikanAt === null ? null : r.dikembalikanAt.toISOString(),
  };
}

/** Satu langkah riwayat QC aset. */
export interface QcLangkahItemWire {
  id: number;
  langkah: string;
  keputusan: string;
  catatan: string | null;
  output_link_snapshot: string | null;
  ditugaskan_ke: string | null;
  actor_id: string;
  actor_nama: string;
  created_at: string;
}

export function qcLangkahItemToWire(r: creativeQc.QcLangkahItem): QcLangkahItemWire {
  return {
    id: r.id, langkah: r.langkah, keputusan: r.keputusan, catatan: r.catatan,
    output_link_snapshot: r.outputLinkSnapshot, ditugaskan_ke: r.ditugaskanKe, actor_id: r.actorId,
    actor_nama: r.actorNama, created_at: r.createdAt.toISOString(),
  };
}

/** GET /briefs/{id}/assets/qc-status — posisi QC + riwayat per aset. */
export interface AssetQcStatusWire {
  asset_id: string;
  status: string;
  posisi: string | null;
  riwayat: QcLangkahItemWire[];
}

export function assetQcStatusToWire(r: creativeQc.AssetQcStatus): AssetQcStatusWire {
  return { asset_id: r.assetId, status: r.status, posisi: r.posisi, riwayat: r.riwayat.map(qcLangkahItemToWire) };
}

/** GET/PUT /creative/peran-pic — peran Tim Creative per anggota. */
export interface PeranPicRowWire {
  employee_id: string;
  nama: string;
  jabatan: string;
  level: string;
  peran: string[];
  sumber: string;
}

export function peranPicRowToWire(r: creativeQc.PeranPicRow): PeranPicRowWire {
  return { employee_id: r.employeeId, nama: r.nama, jabatan: r.jabatan, level: r.level, peran: [...r.peran], sumber: r.sumber };
}

// --- PR-B (2026-11-24) — tugas tahap Creative per output. ---

/** Satu tugas tahap (CTT-). Semua kunci selalu dikirim, null eksplisit (O43). */
export interface TahapTugasWire {
  id: string;
  brief_id: string;
  brief_title: string;
  brief_referensi: string;
  client_id: string;
  client_nama: string;
  asset_id: string | null;
  asset_sequence_no: number | null;
  asset_status: string | null;
  asset_output_link: string | null;
  tahap: string;
  pic_employee_id: string | null;
  pic_nama: string;
  due_date: string | null;
  due_efektif: string | null;
  overdue: boolean;
  instruksi: string | null;
  output_link: string | null;
  referensi_tugas_id: string | null;
  referensi_link: string | null;
  status: string;
  status_efektif: string;
  catatan_terakhir: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
  /** LSEB-28 — am_review | store_ops_qc | am_final; null bila bukan script menunggu review. */
  review_posisi: string | null;
  /** LSEB-28 — Jenis Kebutuhan Creative Brief; null = Brief lama. */
  brief_jenis_kebutuhan: string | null;
}

export function tahapTugasToWire(t: creativeTahap.TahapTugas): TahapTugasWire {
  return {
    id: t.id, brief_id: t.briefId, brief_title: t.briefTitle, brief_referensi: t.briefReferensi,
    client_id: t.clientId, client_nama: t.clientNama, asset_id: t.assetId, asset_sequence_no: t.assetSequenceNo,
    asset_status: t.assetStatus, asset_output_link: t.assetOutputLink, tahap: t.tahap,
    pic_employee_id: t.picEmployeeId, pic_nama: t.picNama, due_date: t.dueDate, due_efektif: t.dueEfektif,
    overdue: t.overdue, instruksi: t.instruksi, output_link: t.outputLink, referensi_tugas_id: t.referensiTugasId,
    referensi_link: t.referensiLink, status: t.status, status_efektif: t.statusEfektif,
    catatan_terakhir: t.catatanTerakhir, created_by: t.createdBy, created_at: t.createdAt.toISOString(),
    updated_at: t.updatedAt.toISOString(), review_posisi: t.reviewPosisi,
    brief_jenis_kebutuhan: t.briefJenisKebutuhan,
  };
}

/** Request body POST /briefs/{id}/tahap-tugas. Kunci yang tidak dikirim = tidak disentuh saat reassign. */
export interface AssignTahapBody {
  tahap?: string;
  asset_ids?: string[];
  pic_employee_id?: string;
  due_date?: string | null;
  instruksi?: string | null;
  referensi_tugas_id?: string | null;
}

export function toAssignTahapInput(b: AssignTahapBody): creativeTahap.AssignTahapInput {
  return {
    tahap: b.tahap ?? '',
    assetIds: Array.isArray(b.asset_ids) ? b.asset_ids : [],
    picEmployeeId: b.pic_employee_id ?? '',
    ...(b.due_date !== undefined ? { dueDate: b.due_date } : {}),
    ...(b.instruksi !== undefined ? { instruksi: b.instruksi } : {}),
    ...(b.referensi_tugas_id !== undefined ? { referensiTugasId: b.referensi_tugas_id } : {}),
  };
}

/** Satu baris aksi massal tugas tahap. */
export interface TahapAksiBarisWire {
  tugas_id?: string;
  catatan?: string;
  output_link?: string;
}

export function toTahapAksiBaris(rows: TahapAksiBarisWire[] | undefined): creativeTahap.TahapAksiBaris[] {
  return (rows ?? []).map((r) => ({ tugasId: r.tugas_id ?? '', catatan: r.catatan ?? '', outputLink: r.output_link ?? '' }));
}

export interface TahapAksiRowResultWire {
  row_number: number;
  tugas_id: string;
  applied: boolean;
  from_status: string;
  to_status: string;
  reason: string;
}

export interface TahapAksiReportWire {
  applied: number;
  rejected: number;
  rows: TahapAksiRowResultWire[];
  rejections: TahapAksiRowResultWire[];
}

function tahapAksiRowToWire(r: creativeTahap.TahapAksiRowResult): TahapAksiRowResultWire {
  return { row_number: r.rowNumber, tugas_id: r.tugasId, applied: r.applied, from_status: r.fromStatus, to_status: r.toStatus, reason: r.reason };
}

export function tahapAksiReportToWire(r: creativeTahap.TahapAksiReport): TahapAksiReportWire {
  return { applied: r.applied, rejected: r.rejected, rows: r.rows.map(tahapAksiRowToWire), rejections: r.rejections.map(tahapAksiRowToWire) };
}

export interface TahapHandoverItemWire {
  brief_id: string;
  brief_title: string;
  client_nama: string;
  asset_id: string | null;
  asset_sequence_no: number | null;
  link_referensi: string | null;
  due_brief: string | null;
  /** LSEB-28 poin 3 — penelusuran asal baris. */
  divisi_tujuan: string;
  jenis_kebutuhan: string | null;
  asal: string;
  aset_dibuat_oleh: string | null;
  status_guideline: string | null;
  status_idea: string | null;
}

function tahapHandoverItemToWire(h: creativeTahap.HandoverItem): TahapHandoverItemWire {
  return {
    brief_id: h.briefId, brief_title: h.briefTitle, client_nama: h.clientNama, asset_id: h.assetId,
    asset_sequence_no: h.assetSequenceNo, link_referensi: h.linkReferensi, due_brief: h.dueBrief,
    divisi_tujuan: h.divisiTujuan, jenis_kebutuhan: h.jenisKebutuhan, asal: h.asal,
    aset_dibuat_oleh: h.asetDibuatOleh, status_guideline: h.statusGuideline, status_idea: h.statusIdea,
  };
}

export interface HandoverQueuesWire {
  perlu_guideline: TahapHandoverItemWire[];
  perlu_idea: TahapHandoverItemWire[];
  perlu_script: TahapHandoverItemWire[];
  perlu_shooting: TahapHandoverItemWire[];
  perlu_editing: TahapHandoverItemWire[];
  perlu_posting: TahapHandoverItemWire[];
}

export function handoverQueuesToWire(q: creativeTahap.HandoverQueues): HandoverQueuesWire {
  return {
    perlu_guideline: q.perluGuideline.map(tahapHandoverItemToWire), perlu_idea: q.perluIdea.map(tahapHandoverItemToWire),
    perlu_script: q.perluScript.map(tahapHandoverItemToWire), perlu_shooting: q.perluShooting.map(tahapHandoverItemToWire),
    perlu_editing: q.perluEditing.map(tahapHandoverItemToWire), perlu_posting: q.perluPosting.map(tahapHandoverItemToWire),
  };
}

export interface HitungStatusWire {
  total: number;
  belum: number;
  berjalan: number;
  menunggu_qc: number;
  menunggu_approval: number;
  revisi: number;
  selesai: number;
  overdue: number;
}

function hitungStatusToWire(h: creativeTahap.HitungStatus): HitungStatusWire {
  return {
    total: h.total, belum: h.belum, berjalan: h.berjalan, menunggu_qc: h.menungguQc,
    menunggu_approval: h.menungguApproval, revisi: h.revisi, selesai: h.selesai, overdue: h.overdue,
  };
}

export interface WorkloadPicWire {
  pic_employee_id: string;
  pic_nama: string;
  aktif: number;
  selesai: number;
  belum: number;
  menunggu_qc: number;
  overdue: number;
}

export interface OverviewPerPeranWire {
  content_strategist: HitungStatusWire;
  content_creator: HitungStatusWire;
  smo: HitungStatusWire;
}

export interface OverviewBottleneckWire {
  guideline: number;
  script: number;
  qc_script: number;
  approval_script: number;
  shooting: number;
  editing: number;
  qc_aset_smo: number;
  approval_am_aset: number;
  qc_store_ops: number;
  posting: number;
}

export interface CreativeOverviewWire {
  brief_diproses: number;
  ringkasan: HitungStatusWire;
  per_peran: OverviewPerPeranWire;
  workload: WorkloadPicWire[];
  bottleneck: OverviewBottleneckWire;
  hari_ini: string;
}

export function creativeOverviewToWire(o: creativeTahap.CreativeOverview): CreativeOverviewWire {
  return {
    brief_diproses: o.briefDiproses,
    ringkasan: hitungStatusToWire(o.ringkasan),
    per_peran: {
      content_strategist: hitungStatusToWire(o.perPeran.contentStrategist),
      content_creator: hitungStatusToWire(o.perPeran.contentCreator),
      smo: hitungStatusToWire(o.perPeran.smo),
    },
    workload: o.workload.map((w) => ({
      pic_employee_id: w.picEmployeeId, pic_nama: w.picNama, aktif: w.aktif, selesai: w.selesai,
      belum: w.belum, menunggu_qc: w.menungguQc, overdue: w.overdue,
    })),
    bottleneck: {
      guideline: o.bottleneck.guideline, script: o.bottleneck.script, qc_script: o.bottleneck.qcScript,
      approval_script: o.bottleneck.approvalScript, shooting: o.bottleneck.shooting, editing: o.bottleneck.editing,
      qc_aset_smo: o.bottleneck.qcAsetSmo, approval_am_aset: o.bottleneck.approvalAmAset,
      qc_store_ops: o.bottleneck.qcStoreOps, posting: o.bottleneck.posting,
    },
    hari_ini: o.hariIni,
  };
}

// --- M8 Ads ---

/** module8_ads.Campaign — an Ad Campaign with its derived §5 performance view. */
/** Satu SKU hasil riset (snapshot kampanye / pilihan di form). */
export interface RisetSkuWire {
  kode: string;
  nama: string;
  label: string;
  budget_harian: number | null;
  cpc_maks: number | null;
}

/** Satu video winning hasil Ads Scanner. */
export interface RisetVideoWire {
  url: string;
  kreator: string;
  caption: string;
  sku: string;
  gpm: number | null;
  gmv: number;
}

/** Riset yang dipakai sebuah kampanye. */
export interface RisetKampanyeWire {
  run_id: string;
  sku: RisetSkuWire[];
  video: RisetVideoWire[];
}

/** Hasil riset terbaru satu klien (`GET /clients/{id}/riset-iklan`). */
export interface HasilRisetWire {
  run_id: string;
  platform: string;
  dibuat_pada: string;
  sku: RisetSkuWire[];
  video: RisetVideoWire[];
}

function risetSkuToWire(s: ads.RisetSku): RisetSkuWire {
  return { kode: s.kode, nama: s.nama, label: s.label, budget_harian: s.budgetHarian, cpc_maks: s.cpcMaks };
}

function risetVideoToWire(v: ads.RisetVideo): RisetVideoWire {
  return { url: v.url, kreator: v.kreator, caption: v.caption, sku: v.sku, gpm: v.gpm, gmv: v.gmv };
}

export function hasilRisetToWire(r: adsriset.HasilRiset): HasilRisetWire {
  return {
    run_id: r.runId, platform: r.platform, dibuat_pada: r.dibuatPada,
    sku: r.sku.map(risetSkuToWire), video: r.video.map(risetVideoToWire),
  };
}

export interface CampaignWire {
  id: string;
  brief_id: string;
  client_id: string;
  platform: string;
  objective: string;
  /** ADS-REVISI-UI R1 — Budget HARIAN. */
  budget: number;
  budget_display: string;
  start_date: string;
  /** ADS-REVISI-UI R2 — `''` kalau rencana selesai belum ditentukan. */
  end_date: string;
  target_kpi: string;
  status: string;
  /** M16 LT-41 — GMV Max Product | GMV Max Live | TTAM. */
  tipe_iklan: string;
  /** M16 LT-42 (Ads Management Date) — hari tambahan manual. */
  additional_days: number;
  /** ADS-PERIODE-IKLAN-AKTUAL — tanggal iklan sungguhan mulai/selesai, `''` kalau belum. */
  iklan_mulai: string;
  iklan_selesai: string;
  /** Hari kalender iklan berjalan (inklusif), `null` kalau belum pernah dimulai. Turunan. */
  hari_iklan_berjalan: number | null;
  /** ADS-REVISI-UI R1 — hari berjalan − hari jeda; `null` kalau belum pernah dimulai. Turunan. */
  hari_iklan_aktif: number | null;
  /** ADS-REVISI-UI R1 — Budget Harian × Hari Iklan Aktif (rencana). Turunan. */
  estimasi_budget_terpakai: number | null;
  estimasi_budget_terpakai_display: string;
  /**
   * B-5 / K-3 — Brief Creative sumber brief setup kampanye ini
   * (`briefs.source_creative_brief_id`, kolom F-4), atau `''`. Selalu dikirim:
   * picker aset di halaman kampanye menyaring ke nilai ini, dan kunci yang
   * HILANG lebih berbahaya daripada string kosong (CLAUDE.md).
   */
  source_creative_brief_id: string;
  riset: RisetKampanyeWire | null;
  total_spend: number;
  total_spend_display: string;
  total_gmv: number;
  total_gmv_display: string;
  roas: number | null;
  roas_display: string;
  linked_asset_ids: string[];
  metric_entry_count: number;
  optimization_count: number;
  underperforming_streak: number;
  escalation_flagged: boolean;
  created_by: string;
  created_at: string;
}

export function campaignToWire(c: ads.Campaign): CampaignWire {
  return {
    id: c.id, brief_id: c.briefId, client_id: c.clientId, platform: c.platform, objective: c.objective,
    budget: c.budget, budget_display: c.budgetDisplay, start_date: c.startDate, end_date: c.endDate,
    target_kpi: c.targetKpi, status: c.status, tipe_iklan: c.tipeIklan, additional_days: c.additionalDays,
    iklan_mulai: c.iklanMulai, iklan_selesai: c.iklanSelesai, hari_iklan_berjalan: c.hariIklanBerjalan,
    hari_iklan_aktif: c.hariIklanAktif, estimasi_budget_terpakai: c.estimasiBudgetTerpakai,
    estimasi_budget_terpakai_display: c.estimasiBudgetTerpakaiDisplay,
    source_creative_brief_id: c.sourceCreativeBriefId,
    riset: c.riset ? { run_id: c.riset.runId, sku: c.riset.sku.map(risetSkuToWire), video: c.riset.video.map(risetVideoToWire) } : null,
    total_spend: c.totalSpend, total_spend_display: c.totalSpendDisplay,
    total_gmv: c.totalGmv, total_gmv_display: c.totalGmvDisplay, roas: c.roas, roas_display: c.roasDisplay,
    linked_asset_ids: c.linkedAssetIds, metric_entry_count: c.metricEntryCount, optimization_count: c.optimizationCount,
    underperforming_streak: c.underperformingStreak, escalation_flagged: c.escalationFlagged,
    created_by: c.createdBy, created_at: c.createdAt.toISOString(),
  };
}

/** ADS-REVISI-UI R4 — satu baris daftar kampanye (`GET /campaigns`). */
export interface CampaignListRowWire {
  id: string;
  brief_id: string;
  client_id: string;
  client_nama: string;
  client_toko: string;
  platform: string;
  tipe_iklan: string;
  objective: string;
  budget: number;
  budget_display: string;
  start_date: string;
  end_date: string;
  status: string;
  iklan_mulai: string;
  iklan_selesai: string;
  hari_iklan_berjalan: number | null;
  hari_iklan_aktif: number | null;
  estimasi_budget_terpakai: number | null;
  estimasi_budget_terpakai_display: string;
  created_by: string;
  created_by_nama: string;
  created_at: string;
}

export function campaignListRowToWire(c: ads.CampaignListRow): CampaignListRowWire {
  return {
    id: c.id, brief_id: c.briefId, client_id: c.clientId, client_nama: c.clientNama, client_toko: c.clientToko,
    platform: c.platform, tipe_iklan: c.tipeIklan, objective: c.objective, budget: c.budget,
    budget_display: c.budgetDisplay, start_date: c.startDate, end_date: c.endDate, status: c.status,
    iklan_mulai: c.iklanMulai, iklan_selesai: c.iklanSelesai, hari_iklan_berjalan: c.hariIklanBerjalan,
    hari_iklan_aktif: c.hariIklanAktif, estimasi_budget_terpakai: c.estimasiBudgetTerpakai,
    estimasi_budget_terpakai_display: c.estimasiBudgetTerpakaiDisplay,
    created_by: c.createdBy, created_by_nama: c.createdByNama, created_at: c.createdAt.toISOString(),
  };
}

/** ADS-REVISI-UI R3 — Target KPI warisan brief (`GET /briefs/{id}/ads-target-kpi`). */
export interface AdsTargetKpiWire {
  target_kpi: string;
  /** 'strategi' | 'plan' | '' — `''` = brief tidak membawa KPI, Advertiser mengisi manual. */
  sumber: string;
}

/** module16_ads.AdsManagementDate — Ads Management Date, LT-42 (end_date turunan). */
export interface AdsManagementDateWire {
  start_date: string;
  /** BULAN kalender dari MSL; `additional_days`/`total_hari_hold` tetap HARI. */
  durasi_bulan: number;
  additional_days: number;
  total_hari_hold: number;
  end_date: string;
}

export function adsManagementDateToWire(d: ads.AdsManagementDate): AdsManagementDateWire {
  return {
    start_date: d.startDate, durasi_bulan: d.durasiBulan, additional_days: d.additionalDays,
    total_hari_hold: d.totalHariHold, end_date: d.endDate,
  };
}

/** module8_ads.MetricEntry — one recorded §9.4 Metric Entry. */
export interface MetricEntryWire {
  id: string;
  campaign_id: string;
  period_start: string;
  period_end: string;
  spend: number;
  gmv: number;
  entry_method: string;
  entered_by: string;
  created_at: string;
}

export function metricEntryToWire(m: ads.MetricEntry): MetricEntryWire {
  return {
    id: m.id, campaign_id: m.campaignId, period_start: m.periodStart, period_end: m.periodEnd,
    spend: m.spend, gmv: m.gmv, entry_method: m.entryMethod, entered_by: m.enteredBy, created_at: m.createdAt.toISOString(),
  };
}

/** module8_ads.Optimization — one recorded OPT- Optimization Log entry. */
export interface OptimizationWire {
  id: string;
  campaign_id: string;
  change_type: string;
  before_value: string;
  after_value: string;
  reason: string;
  actor: string;
  created_at: string;
}

export function optimizationToWire(o: ads.Optimization): OptimizationWire {
  return {
    id: o.id, campaign_id: o.campaignId, change_type: o.changeType, before_value: o.beforeValue,
    after_value: o.afterValue, reason: o.reason, actor: o.actor, created_at: o.createdAt.toISOString(),
  };
}

/** Request body → CampaignInput. */
export function toCampaignInput(b: {
  platform?: string; objective?: string; budget?: string; start_date?: string; end_date?: string | null; target_kpi?: string;
  tipe_iklan?: string;
}): ads.CampaignInput {
  return {
    platform: b.platform ?? '', objective: b.objective ?? '', budget: b.budget ?? '',
    startDate: b.start_date ?? '', endDate: b.end_date ?? null, targetKpi: b.target_kpi ?? '',
    tipeIklan: b.tipe_iklan ?? '',
  };
}

/** Request body → pilihan riset (ID saja); `null` = kampanye tanpa riset. */
export function toPilihanRiset(b: {
  riset?: { run_id?: string; sku?: unknown; video?: unknown } | null;
}): adsriset.PilihanRiset | null {
  if (!b.riset || typeof b.riset.run_id !== 'string') return null;
  const daftar = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  return { runId: b.riset.run_id, sku: daftar(b.riset.sku), video: daftar(b.riset.video) };
}

/** Request body → MetricInput. */
export function toMetricInput(b: {
  period_start?: string; period_end?: string; spend?: string; gmv?: string; ctr?: number | null; cvr?: number | null;
  clicks?: number | null; impressions?: number | null; conversions?: number | null; entry_method?: string;
}): ads.MetricInput {
  return {
    periodStart: b.period_start ?? '', periodEnd: b.period_end ?? '', spend: b.spend ?? '', gmv: b.gmv ?? '',
    ctr: b.ctr ?? null, cvr: b.cvr ?? null,
    clicks: b.clicks ?? null, impressions: b.impressions ?? null, conversions: b.conversions ?? null,
    entryMethod: b.entry_method ?? '',
  };
}

/** Request body → OptimizationInput. */
export function toOptimizationInput(b: {
  change_type?: string; before_value?: string; after_value?: string; reason?: string; old_asset_id?: string; new_asset_id?: string;
}): ads.OptimizationInput {
  return {
    changeType: b.change_type ?? '', beforeValue: b.before_value ?? '', afterValue: b.after_value ?? '',
    reason: b.reason ?? '', oldAssetId: b.old_asset_id ?? '', newAssetId: b.new_asset_id ?? '',
  };
}

// --- M8 laporan mingguan Advertiser (follow-up PR #172, pemilik 2026-08-19) ---

/** One recomputed metric inside a weekly row — realisasi only (no stored target). */
export interface AdsWeeklyMetricWire {
  key: string;
  label: string;
  sifat: string;
  realisasi: number | null;
  realisasi_display: string;
}

/** One ISO week of an Ads Brief: derived numbers + the Advertiser's narrative. */
export interface AdsWeeklyReportWire {
  brief_id: string;
  iso_year: number;
  iso_week: number;
  minggu_mulai: string;
  minggu_akhir: string;
  metrik: AdsWeeklyMetricWire[];
  berjalan: boolean;
  terisi: boolean;
  terlambat: boolean;
  /** M16 LT-43 — Weekly (default) | Mini | Monthly | Content Analysis. */
  jenis: string;
  analisa: string;
  saran: string;
  kendala: string;
  diisi_oleh: string;
  diisi_pada: string | null;
}

export function adsWeeklyReportToWire(r: ads.WeeklyReportRow): AdsWeeklyReportWire {
  return {
    brief_id: r.briefId, iso_year: r.isoYear, iso_week: r.isoWeek,
    minggu_mulai: r.mingguMulai, minggu_akhir: r.mingguAkhir,
    metrik: r.metrik.map((m) => ({
      key: m.key, label: m.label, sifat: m.sifat,
      realisasi: m.realisasi, realisasi_display: m.realisasiDisplay,
    })),
    berjalan: r.berjalan, terisi: r.terisi, terlambat: r.terlambat, jenis: r.jenis,
    analisa: r.analisa, saran: r.saran, kendala: r.kendala,
    diisi_oleh: r.diisiOleh, diisi_pada: r.diisiPada === null ? null : r.diisiPada.toISOString(),
  };
}

export interface AdsWeeklyReportViewWire {
  brief_id: string;
  minggu: AdsWeeklyReportWire[];
  belum_diisi: number;
  dipotong: boolean;
}

export function adsWeeklyReportViewToWire(v: ads.WeeklyReportView): AdsWeeklyReportViewWire {
  return {
    brief_id: v.briefId, minggu: v.minggu.map(adsWeeklyReportToWire),
    belum_diisi: v.belumDiisi, dipotong: v.dipotong,
  };
}

/** Request body → WeeklyReportInput. */
export function toAdsWeeklyReportInput(b: {
  minggu_mulai?: string; analisa?: string; saran?: string; kendala?: string; jenis?: string;
}): ads.WeeklyReportInput {
  return {
    mingguMulai: b.minggu_mulai ?? '', analisa: b.analisa ?? '', saran: b.saran ?? '', kendala: b.kendala ?? '',
    jenis: b.jenis ?? '',
  };
}

// --- M9 KOL ---

/** module9_kol.Booking — a Creator Booking with its derived fields. */
export interface BookingWire {
  id: string;
  brief_id: string;
  creator_name: string;
  creator_handle?: string;
  platform: string;
  niche?: string;
  source_pool: string;
  pool_reference?: string;
  agreed_rate: number;
  agreed_rate_display: string;
  status: string;
  content_link?: string;
  qc_notes?: string;
  sla_target_hours?: number;
  hours_logged?: number;
  assigned_coordinator?: string;
  attributed_gmv?: number;
  qty_video: number;
  qty_live: number;
  revision_count: number;
  payment_status: string;
  sourcing_stall_flagged: boolean;
  created_by: string;
  created_at: string;
}

export function bookingToWire(b: kol.Booking): BookingWire {
  return {
    id: b.id, brief_id: b.briefId, creator_name: b.creatorName,
    ...(b.creatorHandle ? { creator_handle: b.creatorHandle } : {}),
    platform: b.platform, ...(b.niche ? { niche: b.niche } : {}), source_pool: b.sourcePool,
    ...(b.poolReference ? { pool_reference: b.poolReference } : {}),
    agreed_rate: b.agreedRate, agreed_rate_display: b.agreedRateDisplay, status: b.status,
    ...(b.contentLink ? { content_link: b.contentLink } : {}), ...(b.qcNotes ? { qc_notes: b.qcNotes } : {}),
    ...(b.slaTargetHours !== null ? { sla_target_hours: b.slaTargetHours } : {}),
    ...(b.hoursLogged !== null ? { hours_logged: b.hoursLogged } : {}),
    ...(b.assignedCoordinator ? { assigned_coordinator: b.assignedCoordinator } : {}),
    ...(b.attributedGmv !== null ? { attributed_gmv: b.attributedGmv } : {}),
    qty_video: b.qtyVideo, qty_live: b.qtyLive,
    revision_count: b.revisionCount, payment_status: b.paymentStatus,
    sourcing_stall_flagged: b.sourcingStallFlagged, created_by: b.createdBy,
    created_at: b.createdAt.toISOString(),
  };
}

/** kol.MonthlyKolReport → wire (§9 Monthly KOL Report rollup). */
export interface MonthlyKolReportWire {
  coordinator_id: string;
  year: number;
  month: number;
  total_bookings: number;
  qc_passed_count: number;
  qc_pass_rate: number | null;
  qc_pass_rate_display: string;
  average_sourcing_hours: number | null;
  average_sourcing_display: string;
  total_spend: number;
  total_spend_display: string;
  escalation_count: number;
}

export function monthlyKolReportToWire(r: kol.MonthlyKolReport): MonthlyKolReportWire {
  return {
    coordinator_id: r.coordinatorId,
    year: r.year,
    month: r.month,
    total_bookings: r.totalBookings,
    qc_passed_count: r.qcPassedCount,
    qc_pass_rate: r.qcPassRate,
    qc_pass_rate_display: r.qcPassRateDisplay,
    average_sourcing_hours: r.averageSourcingHours,
    average_sourcing_display: r.averageSourcingDisplay,
    total_spend: r.totalSpend,
    total_spend_display: r.totalSpendDisplay,
    escalation_count: r.escalationCount,
  };
}

/** module9_kol.PaymentRequest — one Creator Payment Request. */
export interface PaymentRequestWire {
  id: string;
  booking_id: string;
  amount: number;
  amount_display: string;
  payment_details: string;
  status: string;
  rejection_reason?: string;
  requested_by: string;
  paid_by?: string;
  created_by: string;
  created_at: string;
}

export function paymentRequestToWire(p: kol.PaymentRequest): PaymentRequestWire {
  return {
    id: p.id, booking_id: p.bookingId, amount: p.amount, amount_display: p.amountDisplay,
    payment_details: p.paymentDetails, status: p.status,
    ...(p.rejectionReason ? { rejection_reason: p.rejectionReason } : {}),
    requested_by: p.requestedBy, ...(p.paidBy ? { paid_by: p.paidBy } : {}),
    created_by: p.createdBy, created_at: p.createdAt.toISOString(),
  };
}

/** module9_kol.BookingMetrics — the §7/§11 recompute-from-log Booking metrics. */
export interface BookingMetricsWire {
  booking_id: string;
  status: string;
  sla_target_hours: number | null;
  sourcing_turnaround_hours: number | null;
  delivery_turnaround_hours: number | null;
  overall_turnaround_hours: number | null;
  speed_score_pct: number | null;
  speed_score_display: string;
  revision_count: number;
  excluded_from_speed_score: boolean;
  approved_period_wib: string;
}

export function bookingMetricsToWire(m: kol.BookingMetrics): BookingMetricsWire {
  return {
    booking_id: m.bookingId, status: m.status, sla_target_hours: m.slaTargetHours,
    sourcing_turnaround_hours: m.sourcingTurnaroundHours, delivery_turnaround_hours: m.deliveryTurnaroundHours,
    overall_turnaround_hours: m.overallTurnaroundHours, speed_score_pct: m.speedScorePct,
    speed_score_display: m.speedScoreDisplay, revision_count: m.revisionCount,
    excluded_from_speed_score: m.excludedFromSpeedScore, approved_period_wib: m.approvedPeriodWib,
  };
}

/** module9_kol.CreatorList — the Brief-level compiled Creator List. */
export interface CreatorListWire {
  brief_id: string;
  creator_list_link?: string;
  included_bookings: string[];
  last_compiled: string | null;
  eligible_bookings: string[];
}

export function creatorListToWire(c: kol.CreatorList): CreatorListWire {
  return {
    brief_id: c.briefId, ...(c.creatorListLink ? { creator_list_link: c.creatorListLink } : {}),
    included_bookings: c.includedBookings, last_compiled: c.lastCompiled ? c.lastCompiled.toISOString() : null,
    eligible_bookings: c.eligibleBookings,
  };
}

/** Request body → BookingInput. */
export function toBookingInput(b: {
  creator_name?: string; creator_handle?: string; platform?: string; niche?: string;
  source_pool?: string; pool_reference?: string; agreed_rate?: string; assigned_coordinator?: string;
  qty_video?: number | string; qty_live?: number | string;
}): kol.BookingInput {
  const toQty = (v: number | string | undefined): number | undefined =>
    v === undefined || v === null || v === '' ? undefined : Number(v);
  return {
    creatorName: b.creator_name ?? '', creatorHandle: b.creator_handle ?? '', platform: b.platform ?? '',
    niche: b.niche ?? '', sourcePool: b.source_pool ?? '', poolReference: b.pool_reference ?? '',
    agreedRate: b.agreed_rate ?? '', assignedCoordinator: b.assigned_coordinator ?? '',
    qtyVideo: toQty(b.qty_video), qtyLive: toQty(b.qty_live),
  };
}

// --- M14 Team Performance (mirrors Go's module14_performance JSON structs) ---

/** module14_performance.Component wire shape (snake_case, per §5.5 full breakdown). */
export interface PerfComponentWire {
  name: string;
  included: boolean;
  diagnostic: boolean;
  raw: number | null;
  capped: number | null;
  base_weight: number;
  effective_weight: number;
  excluded_reason: string;
}

function perfComponentToWire(c: performance.Component): PerfComponentWire {
  return {
    name: c.name,
    included: c.included,
    diagnostic: c.diagnostic,
    raw: c.raw,
    capped: c.capped,
    base_weight: c.baseWeight,
    effective_weight: c.effectiveWeight,
    excluded_reason: c.excludedReason,
  };
}

/** module14_performance.Modifier wire shape (§5.3 Client-Outcome Modifier). */
export interface PerfModifierWire {
  present: boolean;
  value: number;
  source_component: string;
  source_clients: string[];
  raw_average: number | null;
}

function perfModifierToWire(m: performance.Modifier): PerfModifierWire {
  return {
    present: m.present,
    value: m.value,
    source_component: m.sourceComponent,
    source_clients: m.sourceClients,
    raw_average: m.rawAverage,
  };
}

/** module14_performance.Snapshot wire shape (the full breakdown is mandatory, §2 Rule 8). */
export interface PerfSnapshotWire {
  id: string;
  staff_id: string;
  /** Nama tampilan staf, jatuh ke id (feedback OD 2026-10-22, aditif). */
  staff_nama: string;
  role_type: string;
  period_start: string;
  period_end: string;
  profile_score: number | null;
  modifier: PerfModifierWire;
  final_score: number | null;
  score_display: string;
  components: PerfComponentWire[];
  targets_placeholder: boolean;
  computed_at: string | null;
  computed_by: string;
  preview: boolean;
}

export function perfSnapshotToWire(s: performance.Snapshot): PerfSnapshotWire {
  return {
    id: s.id,
    staff_id: s.staffId,
    staff_nama: s.staffNama,
    role_type: s.roleType,
    period_start: s.periodStart,
    period_end: s.periodEnd,
    profile_score: s.profileScore,
    modifier: perfModifierToWire(s.modifier),
    final_score: s.finalScore,
    score_display: s.scoreDisplay,
    components: s.components.map(perfComponentToWire),
    targets_placeholder: s.targetsPlaceholder,
    computed_at: s.computedAt ? s.computedAt.toISOString() : null,
    computed_by: s.computedBy,
    preview: s.preview,
  };
}

/** module14_performance.TeamRollup wire shape (§2 Rule 5 simple average, derived on read). */
/** One member row of a division rollup — web-internal's `TeamMember`. */
export interface PerfTeamMemberWire {
  staff_id: string;
  /** Nama tampilan staf, jatuh ke id (feedback OD 2026-10-22, aditif). */
  staff_nama: string;
  role_type: string;
  final_score: number | null;
  score_display: string;
  /** X-12 Opsi B (pemilik 2026-09-08) — insiden "realisasi belum lengkap", informasional, null untuk selain AM. */
  realisasi_belum_lengkap_count: number | null;
}

export interface PerfTeamRollupWire {
  division: string;
  period: string;
  members: PerfTeamMemberWire[];
  team_average: number | null;
  average_display: string;
}

export function perfTeamRollupToWire(r: performance.TeamRollup): PerfTeamRollupWire {
  return {
    division: r.division,
    period: r.period,
    members: r.members.map((m) => ({
      staff_id: m.staffId,
      staff_nama: m.staffNama,
      role_type: m.roleType,
      final_score: m.finalScore,
      score_display: m.scoreDisplay,
      realisasi_belum_lengkap_count: m.realisasiBelumLengkapCount,
    })),
    team_average: r.teamAverage,
    average_display: r.averageDisplay,
  };
}

/** module14_performance.KPIWeight wire shape (admin KPI-config surface). */
export interface PerfWeightWire {
  role_type: string;
  component: string;
  weight: number;
  updated_at: string;
  updated_by: string;
}

export function perfWeightToWire(w: performance.KPIWeight): PerfWeightWire {
  return {
    role_type: w.roleType,
    component: w.component,
    weight: w.weight,
    updated_at: w.updatedAt.toISOString(),
    updated_by: w.updatedBy,
  };
}

/** module14_performance.PeriodTarget wire shape (OA-2 / O9 normalisation targets). */
export interface PerfTargetWire {
  role_type: string;
  component: string;
  staff_id: string;
  period_start: string;
  target_value: number;
  is_placeholder: boolean;
  updated_at: string;
  updated_by: string;
}

export function perfTargetToWire(t: performance.PeriodTarget): PerfTargetWire {
  return {
    role_type: t.roleType,
    component: t.component,
    staff_id: t.staffId,
    period_start: t.periodStart,
    target_value: t.targetValue,
    is_placeholder: t.isPlaceholder,
    updated_at: t.updatedAt.toISOString(),
    updated_by: t.updatedBy,
  };
}

// ---------------------------------------------------------------------------
// M13 Client Health — Snapshot / Component / ROAS toggle / scan result.
// ---------------------------------------------------------------------------

export interface HealthComponentWire {
  name: string;
  included: boolean;
  raw: number | null;
  capped: number | null;
  base_weight: number;
  effective_weight: number;
  excluded_reason?: string;
}

function healthComponentToWire(c: health.Component): HealthComponentWire {
  return {
    name: c.name, included: c.included, raw: c.raw, capped: c.capped,
    base_weight: c.baseWeight, effective_weight: c.effectiveWeight,
    ...(c.excludedReason ? { excluded_reason: c.excludedReason } : {}),
  };
}

/** module13_health.Snapshot — a stored CHR- snapshot or a live preview. */
export interface HealthSnapshotWire {
  id: string;
  client_id: string;
  period_start: string;
  period_end: string;
  final_health_score: number | null;
  score_display: string;
  band: string;
  roas_toggle_state: boolean;
  components: HealthComponentWire[];
  computed_at?: string;
  computed_by?: string;
  preview: boolean;
}

export function healthSnapshotToWire(s: health.Snapshot): HealthSnapshotWire {
  return {
    id: s.id, client_id: s.clientId, period_start: s.periodStart, period_end: s.periodEnd,
    final_health_score: s.finalHealthScore, score_display: s.scoreDisplay, band: s.band,
    roas_toggle_state: s.roasToggleState, components: s.components.map(healthComponentToWire),
    ...(s.computedAt ? { computed_at: s.computedAt.toISOString() } : {}),
    ...(s.computedBy ? { computed_by: s.computedBy } : {}),
    preview: s.preview,
  };
}

/** module13_health.ROASToggle. */
export interface RoasToggleWire {
  client_id: string;
  override: boolean | null;
  has_ads: boolean;
  has_active: boolean;
  effective: boolean;
}

export function roasToggleToWire(t: health.RoasToggle): RoasToggleWire {
  return { client_id: t.clientId, override: t.override, has_ads: t.hasAds, has_active: t.hasActive, effective: t.effective };
}

/** module13_health.ScanResult. */
export interface HealthScanResultWire {
  period: string;
  snapshots_made: number;
  band_drops_flagged: number;
}

export function healthScanResultToWire(r: health.ScanResult): HealthScanResultWire {
  return { period: r.period, snapshots_made: r.snapshotsMade, band_drops_flagged: r.bandDropsFlagged };
}

/** module13_health.PortfolioRow — one active client's line on the /health landing (D-12). */
export interface HealthPortfolioRowWire {
  client_id: string;
  toko: string;
  owner_am: string;
  band: string;
  score_display: string;
  band_drop: boolean;
  open_complaints: number;
  last_closed_recap_week: string | null;
  last_closed_recap_end: string | null;
  on_hold: boolean;
}

export function healthPortfolioRowToWire(r: health.PortfolioRow): HealthPortfolioRowWire {
  return {
    client_id: r.clientId, toko: r.toko, owner_am: r.ownerAm, band: r.band,
    score_display: r.scoreDisplay, band_drop: r.bandDrop, open_complaints: r.openComplaints,
    last_closed_recap_week: r.lastClosedRecapWeek, last_closed_recap_end: r.lastClosedRecapEnd,
    on_hold: r.onHold,
  };
}

// ---------------------------------------------------------------------------
// T-4c — Client Milestone (Upcoming Milestones, RM-11).
// ---------------------------------------------------------------------------

export interface MilestoneWire {
  id: string;
  client_id: string;
  title: string;
  target_date: string;
  status: string;
  created_at: string;
  created_by: string;
}

export function milestoneToWire(m: milestone.Milestone): MilestoneWire {
  return {
    id: m.id, client_id: m.clientId, title: m.title, target_date: m.targetDate,
    status: m.status, created_at: m.createdAt.toISOString(), created_by: m.createdBy,
  };
}

// ---------------------------------------------------------------------------
// Penugasan Internal (TSK-) — atasan → anggota tim, di luar rantai klien.
//
// The three lateness keys are DERIVED server-side and sent explicitly. They are
// deliberately not left for the page to compute: "am I late" would then have two
// implementations that disagree the moment one of them forgets that the
// comparison is in WIB, and the one the staff member sees would not be the one
// the discipline report counts.
// ---------------------------------------------------------------------------

export interface InternalTaskWire {
  id: string;
  judul: string;
  deskripsi: string;
  assignee_id: string;
  assignee_division: string;
  due_date: string;
  lampiran_link: string;
  link_hasil: string;
  status: string;
  dimulai_pada: string | null;
  selesai_pada: string | null;
  dibatalkan_pada: string | null;
  alasan_pembatalan: string;
  created_at: string;
  created_by: string;
  terlambat_berjalan: boolean;
  selesai_terlambat: boolean;
  hari_terlambat: number;
}

export function internalTaskToWire(t: internaltask.InternalTask): InternalTaskWire {
  return {
    id: t.id, judul: t.judul, deskripsi: t.deskripsi,
    assignee_id: t.assigneeId, assignee_division: t.assigneeDivision,
    due_date: t.dueDate, lampiran_link: t.lampiranLink, link_hasil: t.linkHasil,
    status: t.status,
    // Explicit null, never omitted: a MISSING key blanks a page far more
    // confusingly than a null one (CLAUDE.md, wire boundary).
    dimulai_pada: t.dimulaiPada ? t.dimulaiPada.toISOString() : null,
    selesai_pada: t.selesaiPada ? t.selesaiPada.toISOString() : null,
    dibatalkan_pada: t.dibatalkanPada ? t.dibatalkanPada.toISOString() : null,
    alasan_pembatalan: t.alasanPembatalan,
    created_at: t.createdAt.toISOString(), created_by: t.createdBy,
    terlambat_berjalan: t.terlambatBerjalan,
    selesai_terlambat: t.selesaiTerlambat,
    hari_terlambat: t.hariTerlambat,
  };
}

export interface DisciplineRowWire {
  assignee_id: string;
  assignee_division: string;
  total: number;
  selesai_tepat_waktu: number;
  selesai_terlambat: number;
  terlambat_berjalan: number;
  berjalan: number;
  dibatalkan: number;
  ketepatan_pct: number | null;
  ketepatan_display: string;
  total_hari_terlambat: number;
}

export function disciplineRowToWire(r: internaltask.DisciplineRow): DisciplineRowWire {
  return {
    assignee_id: r.assigneeId, assignee_division: r.assigneeDivision, total: r.total,
    selesai_tepat_waktu: r.selesaiTepatWaktu, selesai_terlambat: r.selesaiTerlambat,
    terlambat_berjalan: r.terlambatBerjalan, berjalan: r.berjalan, dibatalkan: r.dibatalkan,
    // Both forms travel: the raw ratio for sorting/graphing, the pre-formatted
    // string for rendering ("—" on a zero denominator, house rule #7). The page
    // renders `ketepatan_display` VERBATIM and never reformats it.
    ketepatan_pct: r.ketepatanPct, ketepatan_display: r.ketepatanDisplay,
    total_hari_terlambat: r.totalHariTerlambat,
  };
}

// ---------------------------------------------------------------------------
// M11 Board — Dependency (DEP-) + Client Board / My Tasks cards.
// ---------------------------------------------------------------------------

/** module11_board.Dependency — a DEP- row + its DERIVED status. */
export interface DependencyWire {
  id: string;
  source_type: string;
  source_id: string;
  target_type: string;
  target_id: string;
  type: string;
  // Go tags `note` omitempty; here it is emitted explicitly as `null` when empty.
  // A MISSING key is what blanks a page (O43's lesson); `null` does not. House
  // rule: send `null` explicit, never omitempty. Never "simplify" back to omitting.
  note: string | null;
  client_id: string;
  status: string;
  created_by: string;
  created_at: string;
}

export function dependencyToWire(d: board.Dependency): DependencyWire {
  return {
    id: d.id, source_type: d.sourceType, source_id: d.sourceId, target_type: d.targetType,
    target_id: d.targetId, type: d.type, note: d.note ? d.note : null, client_id: d.clientId,
    status: d.status, created_by: d.createdBy, created_at: d.createdAt.toISOString(),
  };
}

/** module11_board.Card — one work unit on the Client Board / My Tasks. */
export interface CardWire {
  id: string;
  type: string;
  division: string;
  client_id: string;
  brief_id: string;
  // Go tags pic/due_date/dependency_badge/created_at omitempty; here every key is
  // emitted explicitly as `null` when empty. A MISSING key is what blanks a page
  // (O43's lesson); `null` does not. House rule: send `null` explicit, never
  // omitempty. `overdue` has no omitempty and is always present, even when false.
  pic: string | null;
  native_status: string;
  universal_column: string;
  due_date: string | null;
  overdue: boolean;
  dependency_badge: string | null;
  created_at: string | null;
}

export function cardToWire(c: board.Card): CardWire {
  return {
    id: c.id, type: c.type, division: c.division, client_id: c.clientId, brief_id: c.briefId,
    pic: c.pic ? c.pic : null, native_status: c.nativeStatus, universal_column: c.universalColumn,
    due_date: c.dueDate ? c.dueDate : null, overdue: c.overdue,
    dependency_badge: c.dependencyBadge ? c.dependencyBadge : null,
    created_at: c.createdAt ? c.createdAt.toISOString() : null,
  };
}

// ---------------------------------------------------------------------------
// M7 Daily Output (§7) + Hours Logged reminder scan (M7-OA-2).
// ---------------------------------------------------------------------------

/** module7_creative.OutputEntry — one auto-logged Daily Output record (§9.4). */
export interface OutputEntryWire {
  output_id: number;
  pic: string;
  output_unit_type: string;
  asset_id: string;
  brief_id: string;
  client_id: string;
  transition: string;
  timestamp: string;
  date_wib: string;
  locked: boolean;
}

/** module7_creative.DailyOutputDay — one PIC's WIB-day auto-logged output feed (§7). */
export interface DailyOutputDayWire {
  pic: string;
  date_wib: string;
  locked: boolean;
  total: number;
  approved_count: number;
  entries: OutputEntryWire[];
}

/** Maps the camelCase DailyOutputDay to the snake_case wire shape (Go §9.4 JSON). */
export function dailyOutputToWire(d: creative.DailyOutputDay): DailyOutputDayWire {
  return {
    pic: d.pic, date_wib: d.dateWib, locked: d.locked, total: d.total, approved_count: d.approved,
    entries: d.entries.map((e) => ({
      output_id: e.outputId, pic: e.pic, output_unit_type: e.outputUnitType, asset_id: e.assetId,
      brief_id: e.briefId, client_id: e.clientId, transition: e.transition,
      timestamp: e.timestamp.toISOString(), date_wib: e.dateWib, locked: e.locked,
    })),
  };
}

/** module7_creative.ScanHoursReminderResult — the reminder sweep tally. */
export interface ScanHoursReminderResultWire {
  reminders_sent: number;
}

export function scanHoursReminderResultToWire(r: creative.ScanHoursReminderResult): ScanHoursReminderResultWire {
  return { reminders_sent: r.remindersSent };
}

// --- M10 Live Stream (contract mirrors archive/backend-go/internal/module10_livestream
//     Session json tags + web-internal/src/lib/livestream.ts Session) ---

/**
 * module10_livestream.Session as web-internal's `Session` expects it. Result-only
 * fields are `omitempty` in the Go source and simply ABSENT from JSON until they
 * are set (the FE treats missing the same as empty — never coerced to 0/false),
 * so the mapper omits them while null/empty. Money follows the M10 contract: `gmv`
 * is the raw rupiah NUMBER (calc/sort only) and `gmv_display` is the pre-formatted
 * "Rp. X.XXX.XXX,00" — the FE never reformats `gmv` (house rule #7).
 */
export interface SessionWire {
  id: string;
  brief_id: string;
  /** LT-61: the vendor entitled to self-serve this Session, or null when unresolved. */
  vendor_id: string | null;
  platform: string;
  requested_datetime: string;
  target_duration_hours: number;
  products_talent?: string;
  special_instructions?: string;
  status: string;
  actual_datetime?: string;
  actual_duration_hours?: number;
  viewers_peak?: number;
  viewers_avg?: number;
  orders_generated?: number;
  gmv?: number;
  gmv_display?: string;
  vendor_report_link?: string;
  reconciliation_notes?: string;
  data_confidence_tier: string;
  created_by: string;
  created_at: string;
}

/** Maps a domain Session (camelCase) to the snake_case Session wire shape. */
export function sessionToWire(s: livestream.Session): SessionWire {
  const w: SessionWire = {
    id: s.id,
    brief_id: s.briefId,
    vendor_id: s.vendorId,
    platform: s.platform,
    requested_datetime: s.requestedDatetime.toISOString(),
    target_duration_hours: s.targetDurationHours,
    status: s.status,
    data_confidence_tier: s.dataConfidenceTier,
    created_by: s.createdBy,
    created_at: s.createdAt.toISOString(),
  };
  // Optional request fields (omitempty: absent while empty).
  if (s.productsTalent) w.products_talent = s.productsTalent;
  if (s.specialInstructions) w.special_instructions = s.specialInstructions;
  // Result-only fields (omitempty: absent until [Completed] / [Discrepancy Flagged]).
  if (s.actualDatetime) w.actual_datetime = s.actualDatetime.toISOString();
  if (s.actualDurationHours !== null) w.actual_duration_hours = s.actualDurationHours;
  if (s.viewersPeak !== null) w.viewers_peak = s.viewersPeak;
  if (s.viewersAvg !== null) w.viewers_avg = s.viewersAvg;
  if (s.ordersGenerated !== null) w.orders_generated = s.ordersGenerated;
  if (s.gmv !== null) w.gmv = Number(s.gmv); // raw rupiah number for calc/sort only
  if (s.gmvDisplay) w.gmv_display = s.gmvDisplay;
  if (s.vendorReportLink) w.vendor_report_link = s.vendorReportLink;
  if (s.reconciliationNotes) w.reconciliation_notes = s.reconciliationNotes;
  return w;
}

/** LT-61 FE — one Brief a vendor may create a new Session under. */
export interface VendorBriefWire {
  id: string;
  client_toko: string;
}

/** Maps a domain VendorBrief (camelCase) to the snake_case wire shape. */
export function vendorBriefToWire(b: livestream.VendorBrief): VendorBriefWire {
  return { id: b.id, client_toko: b.clientToko };
}

// --- M3 Campaign (acquisition CMP-): mirror the Go module3_campaign JSON tags ---

/** module3_campaign.Campaign — the acquisition Campaign (CMP-) record (end_date nullable). */
export interface MarketingCampaignWire {
  id: string;
  name: string;
  channel: string;
  online: boolean;
  offline: boolean;
  start_date: string;
  end_date: string | null;
  owner_employee_id: string;
  status: string;
  created_by: string;
  created_at: string;
}

/**
 * One row of the lead-intake campaign picker — web-internal's
 * `marketing.ts::SelectableCampaign`.
 *
 * Deliberately NOT MarketingCampaignWire: the picker is served to Sales, so it
 * carries only what identifies a campaign in a dropdown plus the derived lead
 * funnel. No `owner_employee_id`, no `created_by`, no `end_date`, and no money —
 * budget/CPL/CPRL/ROAS stay on the M2 surface. `status` IS carried: it is what
 * lets the UI mark a Paused/Closed/Draft pick instead of presenting it as live.
 *
 * The three counts keep M2's own wire names (`lead_by_dashboard`,
 * `lead_real_by_sales`) so the same number never travels under two spellings;
 * `lead_not_qualified` is their mirror and has no M2 counterpart.
 */
export interface SelectableCampaignWire {
  id: string;
  name: string;
  channel: string;
  status: string;
  start_date: string;
  lead_by_dashboard: number;
  lead_real_by_sales: number;
  lead_not_qualified: number;
}

export function selectableCampaignToWire(c: campaign.SelectableCampaign): SelectableCampaignWire {
  return {
    id: c.id,
    name: c.name,
    channel: c.channel,
    status: c.status,
    start_date: c.startDate,
    lead_by_dashboard: c.leadByDashboard,
    lead_real_by_sales: c.leadRealBySales,
    lead_not_qualified: c.leadNotQualified,
  };
}

export function marketingCampaignToWire(c: campaign.Campaign): MarketingCampaignWire {
  return {
    id: c.id,
    name: c.name,
    channel: c.channel,
    online: c.online,
    offline: c.offline,
    start_date: c.startDate,
    end_date: c.endDate,
    owner_employee_id: c.owner,
    status: c.status,
    created_by: c.createdBy,
    created_at: c.createdAt.toISOString(),
  };
}

/** module3_campaign.Rollup — the Campaign's read-only linkage funnel (M3 §4 Rule 4). */
export interface CampaignRollupWire {
  campaign_id: string;
  leads_generated: number;
  real_leads: number;
  clients_won: number;
  total_value_won: string;
  total_value_won_idr: string;
}

export function campaignRollupToWire(r: campaign.Rollup): CampaignRollupWire {
  return {
    campaign_id: r.campaignId,
    leads_generated: r.leadsGenerated,
    real_leads: r.realLeads,
    clients_won: r.clientsWon,
    total_value_won: r.totalValueWon,
    total_value_won_idr: r.totalValueWonIdr,
  };
}

/** module3_campaign.CampaignClientService — one Service of a won client (§4 Rule 4 drill-down). */
export interface CampaignClientServiceWire {
  service_id: string;
  name: string;
  status: string;
}

/** module3_campaign.CampaignClient — one won client + its Account service statuses (§4 Rule 4 / Flow 2). */
export interface CampaignClientWire {
  client_id: string;
  toko: string;
  nama_pic: string;
  services: CampaignClientServiceWire[];
}

export function campaignClientToWire(c: campaign.CampaignClient): CampaignClientWire {
  return {
    client_id: c.clientId,
    toko: c.toko,
    nama_pic: c.namaPic,
    services: c.services.map((s) => ({ service_id: s.serviceId, name: s.name, status: s.status })),
  };
}

// --- M2 Marketing (performance record + auto-metrics): mirror the Go module2 JSON tags ---

/** module2_marketing.Record — the stored performance record (budget + 1:1 Online/Offline). */
export interface PerformanceRecordWire {
  campaign_id: string;
  budget: string;
  budget_idr: string;
  online: boolean;
  offline: boolean;
  created_by: string;
}

export function performanceRecordToWire(r: marketing.Record): PerformanceRecordWire {
  return {
    campaign_id: r.campaignId,
    budget: r.budget,
    budget_idr: r.budgetIdr,
    online: r.online,
    offline: r.offline,
    created_by: r.createdBy,
  };
}

/** One junk-reason tally of the Auto-Metrics view — web-internal's `JunkReason`. */
export interface JunkReasonWire {
  reason: string;
  count: number;
}

/** module2_marketing.Metrics — the read-only Auto-Metrics view (M2 §4). */
export interface MarketingMetricsWire {
  campaign_id: string;
  /** Campaign owner (§3 Rule 5) — lets the Lead dashboard compare across staff (§5 Rule 2). */
  owner_employee_id: string;
  online: boolean;
  offline: boolean;
  budget: string;
  budget_idr: string;
  lead_by_dashboard: number;
  lead_real_by_sales: number;
  lead_quality_rate: string;
  attributed_sales: string;
  attributed_sales_decimal: string;
  cost_per_lead: string;
  cost_per_real_lead: string;
  roas: string;
  collected_sales: string;
  collected_sales_decimal: string;
  collected_roas: string;
  junk_breakdown: JunkReasonWire[];
}

export function marketingMetricsToWire(m: marketing.Metrics): MarketingMetricsWire {
  return {
    campaign_id: m.campaignId,
    owner_employee_id: m.owner,
    online: m.online,
    offline: m.offline,
    budget: m.budget,
    budget_idr: m.budgetIdr,
    lead_by_dashboard: m.leadByDashboard,
    lead_real_by_sales: m.leadRealBySales,
    lead_quality_rate: m.leadQualityRate,
    attributed_sales: m.attributedSales,
    attributed_sales_decimal: m.attributedSalesDecimal,
    cost_per_lead: m.costPerLead,
    cost_per_real_lead: m.costPerRealLead,
    roas: m.roas,
    collected_sales: m.collectedSales,
    collected_sales_decimal: m.collectedSalesDecimal,
    collected_roas: m.collectedRoas,
    junk_breakdown: m.junkBreakdown.map((j) => ({ reason: j.reason, count: j.count })),
  };
}

// --- M15 Team Portal (aggregates M11/M12/M13/M14; mirrors module15_portal structs) ---

/** module15_portal.StaffLanding — own open tasks (SLA-risk first) + running score + trend. */
export interface StaffLandingWire {
  employee_id: string;
  open_tasks: CardWire[];
  running_score: PerfSnapshotWire | null;
  trend: PerfSnapshotWire[];
}

export function staffLandingToWire(l: portal.StaffLanding): StaffLandingWire {
  return {
    employee_id: l.employeeId,
    open_tasks: l.openTasks.map(cardToWire),
    running_score: l.runningScore === null ? null : perfSnapshotToWire(l.runningScore),
    trend: l.trend.map(perfSnapshotToWire),
  };
}

/** module15_portal.ClientShortcut — a Client-Board drill-through reference (Rule 10). */
export interface ClientShortcutWire {
  client_id: string;
  client_name: string;
  assigned_am: string;
  /** Nama tampilan AM; '' bila AM kosong (feedback OD 2026-10-22, aditif). */
  assigned_am_nama: string;
  board_ref: string;
}

/** module15_portal.TeamPortal — division rollup + client shortcuts + block-approval queue. */
export interface TeamPortalWire {
  division: string;
  performance_rollup: PerfTeamRollupWire;
  client_shortcuts: ClientShortcutWire[];
  block_queue: PendingBlockRequestWire[];
}

export function teamPortalToWire(t: portal.TeamPortal): TeamPortalWire {
  return {
    division: t.division,
    performance_rollup: perfTeamRollupToWire(t.rollup),
    client_shortcuts: t.clients.map((c) => ({
      client_id: c.clientId, client_name: c.clientName, assigned_am: c.assignedAm, assigned_am_nama: c.assignedAmNama,
      board_ref: c.boardRef,
    })),
    block_queue: t.blockQueue.map(pendingBlockRequestToWire),
  };
}

/** portal.SalesServiceCard — satu Service (status apa adanya) di board Progres Layanan Head Sales. */
export interface SalesServiceCardWire {
  client_id: string;
  client_name: string;
  service_id: string;
  service_name: string;
  status: string;
  sales_nama: string;
}

/** portal.SalesServiceBoard — board Progres Layanan Klien untuk Head Sales (keputusan 2026-11-06). */
export interface SalesServiceBoardWire {
  statuses: string[];
  cards: SalesServiceCardWire[];
}

export function salesServiceBoardToWire(b: portal.SalesServiceBoard): SalesServiceBoardWire {
  return {
    statuses: [...b.statuses],
    cards: b.cards.map((c) => ({
      client_id: c.clientId, client_name: c.clientName, service_id: c.serviceId, service_name: c.serviceName,
      status: c.status, sales_nama: c.salesNama,
    })),
  };
}

/** module15_portal.MgmtRow — one Client's latest health band + trend + dragging component. */
export interface MgmtRowWire {
  client_id: string;
  client_name: string;
  assigned_am: string;
  board_ref: string;
  snapshot_id: string;
  period: string;
  score_display: string;
  band: string;
  trend_direction: string;
  dragging_component: string;
  dragging_capped: number | null;
}

/** module15_portal.ManagementDashboard — the portfolio-wide health scan (Rule 11). */
export interface ManagementDashboardWire {
  filter_band: string;
  filter_am: string;
  filter_division: string;
  sort: string;
  rows: MgmtRowWire[];
}

export function managementDashboardToWire(d: portal.ManagementDashboard): ManagementDashboardWire {
  return {
    filter_band: d.filterBand,
    filter_am: d.filterAm,
    filter_division: d.filterDivision,
    sort: d.sort,
    rows: d.rows.map((r) => ({
      client_id: r.clientId, client_name: r.clientName, assigned_am: r.assignedAm, board_ref: r.boardRef,
      snapshot_id: r.snapshotId, period: r.period, score_display: r.scoreDisplay, band: r.band,
      trend_direction: r.trendDirection, dragging_component: r.draggingComponent, dragging_capped: r.draggingCapped,
    })),
  };
}

// ---------------------------------------------------------------------------
// Notification inbox (Phase 0 v2 §9) — C-02.
// ---------------------------------------------------------------------------

/** core/notification.Notification as web-internal's `NotificationItem` expects it. */
export interface NotificationWire {
  id: string;
  event_type: string;
  entity_type: string;
  entity_id: string;
  deep_link: string;
  actor: string;
  created_at: string;
  read_at: string | null;
}

/** GET /notifications body — web-internal's `NotificationsResponse`. */
export interface NotificationsResponseWire {
  data: NotificationWire[];
  unread_count: number;
}

export function notificationToWire(n: notification.Notification): NotificationWire {
  return {
    id: n.id,
    event_type: n.eventType,
    entity_type: n.entityType,
    entity_id: n.entityId,
    deep_link: n.deepLink,
    actor: n.actor,
    created_at: n.createdAt.toISOString(),
    read_at: n.readAt ? n.readAt.toISOString() : null,
  };
}

/** Wraps the inbox in the `{ data, unread_count }` envelope Go and the FE use. */
export function inboxToWire(i: notification.Inbox): NotificationsResponseWire {
  return { data: i.items.map(notificationToWire), unread_count: i.unreadCount };
}

// ---------------------------------------------------------------------------
// M0 quote preview (MSL v2 calculator) — C-03 finding.
// ---------------------------------------------------------------------------

/** module0_sales.LineQuote — one priced service line as web-internal expects it. */
export interface LineQuoteWire {
  service_id: string;
  name: string;
  quantity: number;
  unit: string;
  standard_price_idr: string;
  komisi_idr: string;
  /** ALWAYS non-PPN (D-4) — there is no per-line tax figure by design. */
  subtotal_idr: string;
}

/** module0_sales.Quote — web-internal's `Quote` (lib/sales.ts). */
export interface QuoteWire {
  lines: LineQuoteWire[];
  /** ALWAYS non-PPN — the accrual figure and the commission base (D-4). */
  estimasi_nilai_idr: string;
  /** PPN on the whole invoice; `Rp. 0,00` unless Sales pressed "Include PPN". */
  total_ppn_idr: string;
  /** What the client is billed: base + PPN. */
  nilai_ditagih_idr: string;
  total_komisi_idr: string;
}

/**
 * Maps the domain Quote to the wire shape.
 *
 * The raw `estimasiNilai` / `totalKomisi` are `money.Money` = **bigint**, which
 * JSON.stringify cannot serialize (it throws TypeError). Go marks the very same
 * fields `json:"-"`; this mapper is that contract. Only the pre-formatted IDR
 * strings cross the boundary — which is also house rule #4: the client never
 * sees a raw money scalar it could re-derive differently.
 */
export function quoteToWire(q: sales.Quote): QuoteWire {
  return {
    lines: q.lines.map((l) => ({
      service_id: l.serviceId,
      name: l.name,
      quantity: l.quantity,
      unit: l.unit,
      standard_price_idr: l.standardPriceIdr,
      komisi_idr: l.komisiIdr,
      subtotal_idr: l.subtotalIdr,
    })),
    estimasi_nilai_idr: q.estimasiNilaiIdr,
    total_ppn_idr: q.totalPPNIdr,
    nilai_ditagih_idr: q.nilaiDitagihIdr,
    total_komisi_idr: q.totalKomisiIdr,
  };
}

// --- M0 attempt list + detail (Go module0_sales/reads.go) ---

/** GET /attempts row — web-internal's `AttemptRow` (lib/sales.ts). */
export interface AttemptRowWire {
  id: string;
  lead_id: string;
  lead_name: string;
  phone_number: string;
  source: string;
  owner_employee_id: string;
  owner_nama: string;
  status: string;
  claimed_at: string;
  created_at: string;
}

export function attemptRowToWire(r: sales.AttemptListRow): AttemptRowWire {
  return {
    id: r.id,
    lead_id: r.leadId,
    lead_name: r.leadName,
    phone_number: r.phoneNumber,
    source: r.source,
    owner_employee_id: r.ownerEmployeeId,
    owner_nama: r.ownerNama,
    status: r.status,
    claimed_at: r.claimedAt.toISOString(),
    created_at: r.createdAt.toISOString(),
  };
}

/** qualified_form_services line — web-internal's `QualifiedFormServiceRow`. */
export interface QualifiedFormServiceWire {
  master_service_id: string;
  master_version_no: number;
  name: string;
  quantity: string;
  unit: string | null;
  pricing_mode: string;
  standard_price: string;
  input_amount: string | null;
  subtotal: string;
  commission_rule: string;
  /** FS-6b — tenor yang dipilih, atau null bila memakai durasi versi. */
  durasi_bulan: number | null;
  /** PR-5 — platform baris ini terjual di dalamnya. */
  platform: string;
  /** PR-5 — link toko baris ini, atau null bila mengikuti `store_link` form. */
  store_link: string | null;
}

/** The persisted Qualified form snapshot — web-internal's `QualifiedFormSnapshot`. */
export interface QualifiedFormWire {
  nama_pic: string;
  toko: string;
  kota: string;
  link_toko: string;
  kategori: string;
  platform: string;
  store_link: string | null;
  gmv_baseline: string;
  target_gmv: string;
  marketing_budget: string | null;
  services: QualifiedFormServiceWire[];
}

/** One line of a negotiation proposal — web-internal's `ProposalLineRow`. */
export interface ProposalLineWire {
  master_service_id: string;
  name: string;
  proposed_price: string;
  commission_rule: string;
  payment_terms: string | null;
  /** FS-6b — tenor yang disepakati baris ini, atau null. */
  durasi_bulan: number | null;
  /** PR-5 — platform baris ini (selalu terisi). */
  platform: string;
  /** F-4 — harga MSL hari itu untuk baris ini, independen dari negosiasi. */
  harga_standar: string | null;
}

/** One negotiation proposal + its lines — web-internal's `NegotiationProposalRow`. */
export interface ProposalWire {
  id: string;
  version_no: number;
  proposed_by: string;
  proposed_by_nama: string;
  decision_note: string | null;
  /** F-4 — alasan sales mengajukan harga custom (wajib saat versi ini custom). */
  alasan_nego: string | null;
  created_at: string;
  lines: ProposalLineWire[];
}

/** The attempt block of GET /attempts/{id} — web-internal's `AttemptDetailAttempt`. */
export interface AttemptDetailAttemptWire {
  id: string;
  lead_id: string;
  owner_employee_id: string;
  owner_nama: string;
  /** FS-3: rekan prospek bersama (dua arah), atau null. */
  bersama_owner_employee_id: string | null;
  bersama_owner_nama: string | null;
  status: string;
  claimed_at: string;
  created_at: string;
}

/**
 * The lead block of GET /attempts/{id} — web-internal's `AttemptDetailLead`.
 *
 * Deliberately NARROWER than `LeadRowWire`: this is the lead as the closing page
 * reads it, so it carries no `origin_division` / `open_attempt_count`. Extending
 * `LeadRowWire` here would emit columns no consumer declares.
 */
export interface AttemptDetailLeadWire {
  id: string;
  lead_name: string;
  phone_number: string;
  email: string | null;
  source: string;
  record_status: string;
  origin_campaign_id: string | null;
  last_touch_campaign_id: string | null;
  winning_attempt_id: string | null;
}

/** GET /attempts/{id} — web-internal's `AttemptDetail` (lib/sales.ts). */
export interface AttemptDetailWire {
  attempt: AttemptDetailAttemptWire;
  lead: AttemptDetailLeadWire;
  qualified_form: QualifiedFormWire | null;
  proposals: ProposalWire[];
  nq_reasons: string[];
  allowed_transitions: string[];
}

/**
 * Maps the domain AttemptDetail to the wire shape — a 1:1 port of Go's
 * `AttemptDetail` json tags.
 *
 * `qualified_form` is sent as an explicit `null` when there is no draft yet, not
 * omitted: the FE type declares `QualifiedFormSnapshot | null` and a MISSING key
 * is what blanks the page (the O43 lesson). Same reasoning for the three nullable
 * campaign/email ids on the lead block.
 *
 * `proposals`, `nq_reasons` and `allowed_transitions` are always arrays, never
 * null — Go initializes all three to `[]`, and the FE maps over them unguarded.
 */
export function attemptDetailToWire(d: sales.AttemptDetail): AttemptDetailWire {
  const q = d.qualifiedForm;
  return {
    attempt: {
      id: d.attempt.id,
      lead_id: d.attempt.leadId,
      owner_employee_id: d.attempt.ownerEmployeeId,
      owner_nama: d.attempt.ownerNama,
      bersama_owner_employee_id: d.attempt.bersamaOwnerEmployeeId,
      bersama_owner_nama: d.attempt.bersamaOwnerNama,
      status: d.attempt.status,
      claimed_at: d.attempt.claimedAt.toISOString(),
      created_at: d.attempt.createdAt.toISOString(),
    },
    lead: {
      id: d.lead.id,
      lead_name: d.lead.leadName,
      phone_number: d.lead.phoneNumber,
      email: d.lead.email,
      source: d.lead.source,
      record_status: d.lead.recordStatus,
      origin_campaign_id: d.lead.originCampaignId,
      last_touch_campaign_id: d.lead.lastTouchCampaignId,
      winning_attempt_id: d.lead.winningAttemptId,
    },
    qualified_form: q === null ? null : {
      nama_pic: q.namaPic,
      toko: q.toko,
      kota: q.kota,
      link_toko: q.linkToko,
      kategori: q.kategori,
      platform: q.platform,
      store_link: q.storeLink,
      gmv_baseline: q.gmvBaseline,
      target_gmv: q.targetGmv,
      marketing_budget: q.marketingBudget,
      services: q.services.map((s) => ({
        master_service_id: s.masterServiceId,
        master_version_no: s.masterVersionNo,
        name: s.name,
        quantity: s.quantity,
        unit: s.unit,
        pricing_mode: s.pricingMode,
        standard_price: s.standardPrice,
        input_amount: s.inputAmount,
        subtotal: s.subtotal,
        commission_rule: s.commissionRule,
        durasi_bulan: s.durasiBulan,
        platform: s.platform,
        store_link: s.storeLink,
      })),
    },
    proposals: d.proposals.map((p) => ({
      id: p.id,
      version_no: p.versionNo,
      proposed_by: p.proposedBy,
      proposed_by_nama: p.proposedByNama,
      decision_note: p.decisionNote,
      alasan_nego: p.alasanNego,
      created_at: p.createdAt.toISOString(),
      lines: p.lines.map((l) => ({
        master_service_id: l.masterServiceId,
        name: l.name,
        proposed_price: l.proposedPrice,
        commission_rule: l.commissionRule,
        payment_terms: l.paymentTerms,
        durasi_bulan: l.durasiBulan,
        platform: l.platform,
        harga_standar: l.hargaStandar,
      })),
    })),
    nq_reasons: d.nqReasons,
    allowed_transitions: d.allowedTransitions,
  };
}

// --- R-03 (Kinerja Sales) — renewal/cross-sell (RNW-) on an existing client ---

/** One `renewal_requests` row — web-internal's `Renewal` (lib/renewal.ts). */
export interface RenewalWire {
  id: string;
  client_id: string;
  jenis: string;
  proposed_by: string;
  status: string;
  decision_note: string | null;
  contract_id: string | null;
  transaction_id: string | null;
  created_at: string;
  created_by: string;
}

export function renewalToWire(r: renewal.RenewalRequest): RenewalWire {
  return {
    id: r.id, client_id: r.clientId, jenis: r.jenis, proposed_by: r.proposedBy, status: r.status,
    decision_note: r.decisionNote, contract_id: r.contractId, transaction_id: r.transactionId,
    created_at: r.createdAt.toISOString(), created_by: r.createdBy,
  };
}

/** GET /renewals row — `renewal.listRenewals`'s cross-client shape for the "Perlu Persetujuan Saya" inbox — web-internal's `RenewalListRow`. */
export interface RenewalListRowWire extends RenewalWire {
  client_toko: string;
  client_nama_pic: string;
  proposed_by_nama: string;
}

export function renewalListRowToWire(r: renewal.RenewalListRow): RenewalListRowWire {
  return {
    ...renewalToWire(r),
    client_toko: r.clientToko,
    client_nama_pic: r.clientNamaPic,
    proposed_by_nama: r.proposedByNama,
  };
}

/** One priced line of the newest proposal version — web-internal's `RenewalLine`. */
export interface RenewalLineWire {
  master_service_id: string;
  proposed_price: string;
  commission_rule: string;
  /** FS-6b — tenor yang disepakati baris ini, atau null. */
  durasi_bulan: number | null;
}

/** GET /clients/{id}/renewals/{rid} — web-internal's `RenewalDetail`. */
export interface RenewalDetailWire extends RenewalWire {
  lines: RenewalLineWire[];
}

export function renewalDetailToWire(r: renewal.RenewalDetail): RenewalDetailWire {
  return {
    ...renewalToWire(r),
    lines: r.lines.map((l) => ({
      master_service_id: l.masterServiceId, proposed_price: l.proposedPrice, commission_rule: l.commissionRule,
      durasi_bulan: l.durasiBulan,
    })),
  };
}

/** GET /kol/escalations row — the "Perlu Persetujuan Saya" KOL escalation queue (§10.1). */
export interface PendingEscalationWire {
  booking_id: string;
  brief_id: string;
  client_id: string;
  toko: string;
  creator_name: string;
  division: string;
  coordinator: string;
  coordinator_nama: string;
  owner_am: string;
  updated_at: string;
}

export function pendingEscalationToWire(r: kol.PendingEscalation): PendingEscalationWire {
  return {
    booking_id: r.bookingId, brief_id: r.briefId, client_id: r.clientId, toko: r.toko, creator_name: r.creatorName,
    division: r.division, coordinator: r.coordinator, coordinator_nama: r.coordinatorNama, owner_am: r.ownerAm,
    updated_at: r.updatedAt.toISOString(),
  };
}

// --- M4 Client Record detail (Go clientView / serviceViews) ---

/** module4_client.ServiceLine — web-internal's `ServiceLine` (lib/clients.ts). */
export interface ServiceLineWire {
  id: string;
  master_service_id: string;
  name: string;
  standard_price: string;
  status: string;
}

/** client_platforms row — web-internal's `Platform` (lib/clients.ts). */
export interface PlatformWire {
  client_platform_id: number;
  platform: string;
  store_link?: string;
  managed_since: string | null;
  active: boolean;
  /** R3 — 'awareness' | 'consideration' | 'conversion', or null when the AM has not set one.
   *  Explicit null, never omitted: a missing key blanks the selector on a 200 (O43). */
  tahap_fokus: string | null;
  /** PX-M2a — TERISI = toko ini punya agency plan TAP/SAP, boleh diproses Product
   *  Exchange M3 (docs/DECISIONS.md 2026-09-12). Explicit null, never omitted (O43). */
  shop_id: string | null;
}

/** client_sales_allocations row — web-internal's `Allocation` (lib/clients.ts). */
export interface AllocationWire {
  salesperson_id: string;
  basis_points: number;
}

/** module4_client.Client as web-internal's `Client` type expects it. */
export interface ClientDetailWire {
  id: string;
  nama_pic: string;
  toko: string;
  kota: string;
  kategori: string;
  link_toko: string;
  gmv_baseline: string;
  target_gmv: string;
  total_sales: string;
  marketing_budget: string | null;
  origin_campaign_id: string;
  sales_pic_id: string;
  /**
   * Nama tampilan Sales PIC (`private.employee_display_name`, jatuh ke id) —
   * bug report Tim OD 2026-11-16, aditif. Dibaca sales.getClient di bawah RLS
   * baris klien yang sama: siapa yang boleh melihat klien, melihat nama PIC-nya.
   */
  sales_pic_nama: string;
  commission_payment_pic_id: string;
  /** Nama tampilan Commission & Payment PIC — sama dengan `sales_pic_nama` (aditif). */
  commission_payment_pic_nama: string;
  transaction_id: string;
  payment_intent: string;
  /** Linked transaction's payment_status ('' when no transaction). Not part
   *  of Go's `clientView` — added for the Payment Intent lock on the client
   *  page (owner request, Nerissa, 2026-09-02): FE hides the editable form
   *  once verification has moved this past PAYMENT_MENUNGGU. */
  payment_status: string;
  /** Linked transaction's SPK/MoU link — Sales' input since 2026-11-12. null = none / no transaction. */
  contract_attachment: string | null;
  /** DERIVED — true only when a transaction exists and has no contract link. */
  belum_spk: boolean;
  /** Catatan Closing dari Sales (wajib sejak 2026-11-27). Explicit null untuk klien lama (O43). */
  catatan_closing: string | null;
  released_to_account_at: string | null;
  platforms: PlatformWire[];
  sales_allocation: AllocationWire[];
  services: ServiceLineWire[];
  /** Link Riset Awal terbaru klien (2026-11-27). null = belum ada, atau pembaca di luar RLS riset awal. */
  link_riset_awal: string | null;
}

/**
 * idr formats a raw DB decimal ("9000000.00") as the house IDR string
 * ("Rp. 9.000.000,00").
 *
 * Formatting happens HERE rather than in the domain because `sales.getClient` is
 * a read model straight over `numeric(15,2)` columns, and Go formats the very
 * same fields at the same boundary (`clientView` calls `money.Format()`). House
 * rule #4 still holds either way: only the formatted string crosses the wire, so
 * the client can never re-derive a money value differently than the server did.
 */
function idr(decimal: string): string {
  return money.format(money.parse(decimal));
}

/**
 * Maps the domain ClientDetail (camelCase, raw decimals, Date objects) to the
 * snake_case wire shape web-internal reads — a 1:1 port of Go's `clientView`.
 *
 * Fields Go renders as `""`/omitted for a NULL column are normalized to `''`
 * here (`origin_campaign_id`, `transaction_id`, `payment_intent`) so the FE never
 * has to distinguish null from absent; `marketing_budget` stays nullable because
 * Go's `moneyPtr` returns JSON null for it.
 *
 * `lead_id`, `winning_attempt_id`, `created_at` and the nested `transaction` are
 * deliberately NOT emitted: Go's clientView has no such keys, and the FE `Client`
 * type does not declare them. `sales_pic_nama` WAS on that list until the Tim OD
 * bug report of 2026-11-16 (Sales PIC tampil sebagai NIK di Client Record); it
 * is now emitted, additively, as `GET /clients` already did. The installment schedule
 * reaches the FE through the M5 transaction endpoints instead.
 *
 * `payment_status` is the one deliberate exception to "no key beyond Go's
 * clientView": it flattens `c.transaction?.paymentStatus` so the Payment
 * Intent editor (merged into "Identitas & Baseline", 2026-09-02) can lock
 * itself once verification has started, mirroring
 * `client.setPaymentIntent`'s own IntentLockedError check server-side.
 */
export function clientDetailToWire(c: sales.ClientDetail, spk: finance.SpkLink | null = null): ClientDetailWire {
  // Layered sales_admin (DECISIONS 2026-11-24): transaksi klien orang lain tidak
  // terbaca di bawah RLS, jadi link SPK-nya datang dari `finance.spkLinkOfClient`
  // — hanya dua kunci ini, nominal/status tetap kosong.
  const spkAttachment = c.transaction ? c.transaction.contractAttachment : (spk?.contractAttachment ?? null);
  const spkBelum = c.transaction ? c.transaction.belumSpk : (spk?.belumSpk ?? false);
  return {
    id: c.id,
    nama_pic: c.namaPic,
    toko: c.toko,
    kota: c.kota,
    kategori: c.kategori,
    link_toko: c.linkToko,
    gmv_baseline: idr(c.gmvBaseline),
    target_gmv: idr(c.targetGmv),
    total_sales: idr(c.totalSales),
    marketing_budget: c.marketingBudget === null ? null : idr(c.marketingBudget),
    origin_campaign_id: c.originCampaignId ?? '',
    sales_pic_id: c.salesPicId,
    sales_pic_nama: c.salesPicNama,
    commission_payment_pic_id: c.commissionPaymentPicId,
    commission_payment_pic_nama: c.commissionPaymentPicNama,
    transaction_id: c.transactionId ?? '',
    payment_intent: c.paymentIntent ?? '',
    payment_status: c.transaction?.paymentStatus ?? '',
    contract_attachment: spkAttachment,
    belum_spk: spkBelum,
    catatan_closing: c.catatanClosing ?? null,
    released_to_account_at: c.releasedToAccountAt ? c.releasedToAccountAt.toISOString() : null,
    platforms: c.platforms.map((p) => ({
      client_platform_id: p.clientPlatformId,
      platform: p.platform,
      store_link: p.storeLink ?? undefined,
      managed_since: p.managedSince ? tz.dateString(p.managedSince) : null,
      active: p.active,
      tahap_fokus: p.tahapFokus ?? null,
      shop_id: p.shopId ?? null,
    })),
    sales_allocation: c.allocations.map((a) => ({
      salesperson_id: a.salespersonId,
      basis_points: a.basisPoints,
    })),
    services: c.services.map((s) => ({
      id: s.id,
      master_service_id: s.masterServiceId,
      name: s.name,
      standard_price: idr(s.standardPrice),
      status: s.status,
    })),
    link_riset_awal: c.linkRisetAwal ?? null,
  };
}

/**
 * One row of the client roster — web-internal's clients list page reads
 * `id, toko, kota, kategori, sales_pic_id, sales_pic_nama, payment_intent,
 * released_to_account_at`.
 *
 * NARROWER than Go's `handleListClients`, which renders a full `clientView` per
 * row. The domain read (`client.listClients`) is deliberately a narrow projection,
 * and widening it to full detail would mean an N+1 over platforms/allocations/
 * services for a list nobody reads those from. Every field the FE actually
 * consumes is present; the extra Go keys are not. Logged as an open question
 * (DECISIONS O43) rather than silently settled either way.
 */
export interface ClientListRowWire {
  id: string;
  toko: string;
  nama_pic: string;
  kota: string;
  kategori: string;
  sales_pic_id: string;
  sales_pic_nama: string;
  assigned_am_id: string | null;
  payment_intent: string;
  released_to_account_at: string | null;
  created_at: string;
  /** FS-5b — kontrak TERBARU klien ini; null = belum ada kontrak. */
  contract_durasi_bulan: number | null;
  contract_tanggal_mulai: string | null;
  contract_tanggal_akhir: string | null;
  /** Feedback OD 27-10-2026 — saat Closed-Success; null = bukan hasil closing CDPS. */
  tanggal_closing: string | null;
  /** Hari sejak closing, hanya saat Menunggu Finance; selain itu null. */
  lama_menunggu_hari: number | null;
}

export function clientListRowToWire(r: client.ClientListRow): ClientListRowWire {
  return {
    id: r.id,
    toko: r.toko,
    nama_pic: r.namaPic,
    kota: r.kota,
    kategori: r.kategori,
    sales_pic_id: r.salesPicId,
    sales_pic_nama: r.salesPicNama,
    assigned_am_id: r.assignedAmId,
    payment_intent: r.paymentIntent ?? '',
    released_to_account_at: r.releasedToAccountAt ? r.releasedToAccountAt.toISOString() : null,
    created_at: r.createdAt.toISOString(),
    contract_durasi_bulan: r.contractDurasiBulan,
    contract_tanggal_mulai: r.contractTanggalMulai,
    contract_tanggal_akhir: r.contractTanggalAkhir,
    tanggal_closing: r.tanggalClosing ? r.tanggalClosing.toISOString() : null,
    lama_menunggu_hari: r.lamaMenungguHari,
  };
}

// ---------------------------------------------------------------------------
// Admin plane (employees / role mappings / layered roles) — O44.
// ---------------------------------------------------------------------------

/**
 * `admin.EmployeeRow` as web-internal's `AdminEmployee` expects it.
 *
 * `synced_at` is emitted even though `AdminEmployee` does not declare it: Go's
 * `EmployeeRow` carries it and the field is genuinely useful for "is this
 * directory stale?" — the very question behind O42. Extra keys are inert for the
 * FE, a MISSING key is what breaks a page (O43).
 */
export interface AdminEmployeeWire {
  employee_id: string;
  nama: string;
  email: string;
  divisi: string;
  jabatan: string;
  status_aktif: boolean;
  flagged: boolean;
  synced_at: string | null;
  /**
   * Non-null = access PERMANENTLY revoked (resign). Sent as an explicit `null`
   * rather than omitted when absent: a MISSING key is worse than a null one
   * (CLAUDE.md — the O43 class), and the roster page keys the "Resign" action
   * off this field, so an absent key would silently re-offer the button on
   * someone who has already left.
   */
  resigned_at: string | null;
  /** Linked to Jarvis/HRIS: logs in with the HRIS password (kolom "HRIS"). */
  hris_connected: boolean;
  /** HRIS office email, explicit null when unknown. */
  office_email: string | null;
  /**
   * Level akses efektif (keputusan 2026-12-15) — turunan `employee_claims()`.
   * `'staff' | 'lead' | 'spv' | ''` ('' = tidak terpetakan); `null` bila tidak
   * dilampirkan. Kunci SELALU dikirim (kelas O43).
   */
  level_akses: string | null;
  akses_od: boolean;
  akses_director: boolean;
  akses_sales_admin: boolean;
  /** Jumlah anggota tim AKTIF (bermakna untuk level lead). */
  jumlah_anggota_tim: number;
}

/** admin.EmployeeRow → wire (snake_case; dates as ISO strings). */
export function adminEmployeeToWire(e: admin.EmployeeRow): AdminEmployeeWire {
  const a = e.akses ?? null;
  return {
    level_akses: a ? a.level : null,
    akses_od: a?.od === true,
    akses_director: a?.director === true,
    akses_sales_admin: a?.salesAdmin === true,
    jumlah_anggota_tim: a?.jumlahAnggotaTim ?? 0,
    employee_id: e.employeeId,
    nama: e.nama,
    email: e.email,
    divisi: e.divisi,
    jabatan: e.jabatan,
    status_aktif: e.statusAktif,
    flagged: e.flagged,
    synced_at: e.syncedAt ? e.syncedAt.toISOString() : null,
    resigned_at: e.resignedAt ? e.resignedAt.toISOString() : null,
    hris_connected: e.hrisConnected,
    office_email: e.officeEmail,
  };
}

/** One row of the resign handover list (`admin.HandoverItem`). */
export interface HandoverItemWire {
  kind: string;
  id: string;
  label: string;
}

/** admin.HandoverItem → wire. */
export function handoverItemToWire(h: admin.HandoverItem): HandoverItemWire {
  return { kind: h.kind, id: h.id, label: h.label };
}

/** What `POST /admin/employees/{id}/resign` answers with (`admin.ResignResult`). */
export interface ResignResultWire {
  employee: AdminEmployeeWire;
  handover: HandoverItemWire[];
}

/** admin.ResignResult → wire. */
export function resignResultToWire(r: admin.ResignResult): ResignResultWire {
  return {
    employee: adminEmployeeToWire(r.employee),
    handover: r.handover.map(handoverItemToWire),
  };
}

/**
 * `directory.AssignableEmployee` as web-internal's `AssignableEmployee` expects
 * it — the payload of every "who does this?" dropdown.
 *
 * NARROWER than `AdminEmployeeWire` on purpose: no `email`, no `flagged`, no
 * `synced_at`. The admin roster is Director/OD; this one is read by every actor
 * with a division scope, so it carries only what is needed to pick a person and
 * what the assignment endpoints validate against (`division`/`level`).
 */
export interface AssignableEmployeeWire {
  employee_id: string;
  nama: string;
  divisi: string;
  jabatan: string;
  division: string;
  level: string;
}

/** directory.AssignableEmployee → wire (snake_case). */
export function assignableEmployeeToWire(e: directory.AssignableEmployee): AssignableEmployeeWire {
  return {
    employee_id: e.employeeId,
    nama: e.nama,
    divisi: e.divisi,
    jabatan: e.jabatan,
    division: e.division,
    level: e.level,
  };
}

/** `admin.RoleMapping` as web-internal's `RoleMapping` expects it (`id` string). */
export interface RoleMappingWire {
  id: string;
  divisi: string;
  jabatan: string;
  division: string;
  level: string;
  created_at: string;
}

/** admin.RoleMapping → wire. `id` stays a string — it is a bigint (C03-F2). */
export function roleMappingToWire(m: admin.RoleMapping): RoleMappingWire {
  return {
    id: m.id,
    divisi: m.divisi,
    jabatan: m.jabatan,
    division: m.division,
    level: m.level,
    created_at: m.createdAt.toISOString(),
  };
}

/** `admin.LayeredRole` as web-internal's `LayeredRole` expects it. */
export interface LayeredRoleWire {
  id: string;
  employee_id: string;
  role: string;
  enabled: boolean;
  created_at: string;
}

/** admin.LeadTeamMember → wire (keputusan 2026-12-15). */
export interface LeadTeamMemberWire {
  id: string;
  lead_employee_id: string;
  member_employee_id: string;
  member_nama: string;
  member_divisi: string;
  member_jabatan: string;
  member_division: string;
  aktif: boolean;
  created_at: string;
  created_by: string;
}

export function leadTeamMemberToWire(m: admin.LeadTeamMember): LeadTeamMemberWire {
  return {
    id: m.id,
    lead_employee_id: m.leadEmployeeId,
    member_employee_id: m.memberEmployeeId,
    member_nama: m.memberNama,
    member_divisi: m.memberDivisi,
    member_jabatan: m.memberJabatan,
    member_division: m.memberDivision,
    aktif: m.aktif,
    created_at: m.createdAt.toISOString(),
    created_by: m.createdBy,
  };
}

/** admin.LeadSummary → wire (keputusan 2026-12-15). */
export interface LeadSummaryWire {
  employee_id: string;
  nama: string;
  divisi: string;
  jabatan: string;
  division: string;
  jumlah_anggota_tim: number;
  akses_director?: boolean;
}

export function leadSummaryToWire(l: admin.LeadSummary): LeadSummaryWire {
  return {
    employee_id: l.employeeId,
    nama: l.nama,
    divisi: l.divisi,
    jabatan: l.jabatan,
    division: l.division,
    jumlah_anggota_tim: l.jumlahAnggotaTim,
    ...(l.aksesDirector ? { akses_director: true } : {}),
  };
}

/** admin.LayeredRole → wire. */
export function layeredRoleToWire(r: admin.LayeredRole): LayeredRoleWire {
  return {
    id: r.id,
    employee_id: r.employeeId,
    role: r.role,
    enabled: r.enabled,
    created_at: r.createdAt.toISOString(),
  };
}

/** `auth.CredentialInfo` as the admin credential-status table expects it. */
export interface CredentialInfoWire {
  employee_id: string;
  nama: string;
  email: string;
  divisi: string;
  jabatan: string;
  has_password: boolean;
  must_change_password: boolean;
  locked_until: string | null;
  password_changed_at: string | null;
}

/**
 * auth.CredentialInfo → wire. Carries NO hash and no password field: the audit
 * and wire layers must never surface credential material
 * (SUPABASE_MIGRATION_TECH_APPENDIX §B.3), only its status.
 */
export function credentialInfoToWire(c: auth.CredentialInfo): CredentialInfoWire {
  return {
    employee_id: c.employeeId,
    nama: c.nama,
    email: c.email,
    divisi: c.divisi,
    jabatan: c.jabatan,
    has_password: c.hasPassword,
    must_change_password: c.mustChangePassword,
    locked_until: c.lockedUntil ? c.lockedUntil.toISOString() : null,
    password_changed_at: c.passwordChangedAt ? c.passwordChangedAt.toISOString() : null,
  };
}

// --- M5 Admin & Finance (Go trxView / instViews / reminderViews /
//     outstandingViews / BermasalahStatus) ---
//
// This whole section was MISSING: `finance` was the only domain module with no
// wire mappers at all, so every M5 route either shipped camelCase straight to a
// snake_case client or invented an ad-hoc `{ok:true}`. That is the O43 defect
// class, and in M5 it covered the entire money path — see the route diffs in the
// handoff. Shapes below mirror web-internal/src/lib/finance.ts exactly.
//
// One deliberate difference from Go: Go tags these fields `omitempty`, so a null
// due date DROPS the key. Here a null is emitted explicitly, because the FE types
// declare `string | null` and a MISSING key is what blanks a page (O43's lesson).
// Never "simplify" these back to omitting.

/** module5_finance.InstallmentRow as web-internal's `Installment` expects it. */
export interface InstallmentWire {
  id: string;
  installment_no: number;
  amount: string;
  amount_verified: string;
  due_date: string | null;
  status: string;
  jatuh_tempo: boolean;
  verified_date: string | null;
  verified_by: string;
  proof_of_payment: string;
}

/** Maps a domain InstallmentRow to the wire shape. */
export function installmentToWire(i: finance.InstallmentRow): InstallmentWire {
  return {
    id: i.id,
    installment_no: i.installmentNo,
    // Money is formatted HERE, exactly like Go's `instViews`/`trxView` call
    // `.Format()` — these fields crossed the wire as raw decimals ("9000000.00"),
    // and the finance pages render them as-is, so every amount on Module 5 read
    // "9000000.00" instead of the house "Rp. 9.000.000,00" (rule #7).
    amount: idr(i.amount),
    amount_verified: idr(i.amountVerified),
    // Both are `date` columns (`installments.due_date`, `.verified_date`) and the
    // FE declares them `// YYYY-MM-DD` (account.ts). See remindersToWire for why
    // toISOString() is wrong here. `null` stays explicit — a MISSING key blanks
    // the page, `null` does not (O43 house stance).
    due_date: i.dueDate ? tz.dateString(i.dueDate) : null,
    status: i.status,
    jatuh_tempo: i.jatuhTempo,
    verified_date: i.verifiedDate ? tz.dateString(i.verifiedDate) : null,
    verified_by: i.verifiedBy ?? '',
    proof_of_payment: i.proofOfPayment ?? '',
  };
}

/** module5_finance.TransactionRecord as web-internal's `Transaction` expects it. */
export interface TransactionWire {
  id: string;
  client_id: string;
  payment_intent_scheme: string;
  total_agreed_value: string;
  amount_verified: string;
  amount_outstanding: string;
  /** Σ selisih pembayaran yang tidak ditagih ulang (2026-12-02), IDR terformat; `Rp. 0,00` bila tidak ada. */
  selisih_tidak_ditagih: string;
  payment_status: string;
  bermasalah: boolean;
  contract_attachment: string;
  /** Penanda "Belum SPK" — link kontrak SPK/MoU belum dilampirkan (derived). */
  belum_spk: boolean;
  released_to_account_at: string | null;
  installments: InstallmentWire[];
  // Feedback OD 2026-09-07 Finance #1 — antrean approval menyebut nama toko,
  // bukan cuma `CLI-…`. Nol omitempty (`transactions.client_id` NOT NULL dan
  // join-nya inner, jadi ia selalu terisi); dikirim eksplisit supaya FE tidak
  // pernah menerima kunci yang HILANG.
  toko: string;
}

/** Maps the domain Transaction aggregate to the wire shape (Go trxView). */
export function transactionToWire(t: finance.TransactionAggregate): TransactionWire {
  return {
    id: t.id,
    client_id: t.clientId,
    payment_intent_scheme: t.scheme,
    // Same as installmentToWire: Go's trxView formats all three with `.Format()`,
    // and web-internal's `Transaction` documents them as pre-formatted IDR.
    total_agreed_value: idr(t.totalAgreedValue),
    amount_verified: idr(t.amountVerified),
    amount_outstanding: idr(t.amountOutstanding),
    selisih_tidak_ditagih: idr(t.selisihTidakDitagih),
    payment_status: t.paymentStatus,
    bermasalah: t.bermasalah,
    contract_attachment: t.contractAttachment ?? '',
    belum_spk: t.belumSpk,
    released_to_account_at: t.releasedToAccountAt ? t.releasedToAccountAt.toISOString() : null,
    installments: t.installments.map(installmentToWire),
    toko: t.toko,
    // ANCHOR-WIRE-KEUANGAN (F-1) — titik sisip field wire Jalur A (Uang &
    // Klien: finance/permintaan/contracts/sales). Tambahkan field baru DI SINI;
    // anchor Jalur B ada di briefToWire, ~2.400 baris jauhnya. Aturannya tetap:
    // nol omitempty, kirim `null`/`''` eksplisit.
  };
}

/** One [Bermasalah] vote as web-internal's `BermasalahVote` expects it. */
export interface BermasalahVoteWire {
  division: string;
  decision: string;
  note: string;
  actor: string;
  created_at: string;
}

/** BermasalahStatus as web-internal expects it. */
export interface BermasalahStatusWire {
  transaction_id: string;
  flagged: boolean;
  finance_vote: string;
  account_vote: string;
  director_vote: string;
  escalated: boolean;
  votes: BermasalahVoteWire[];
}

/** Maps the domain [Bermasalah] status view to the wire shape. */
export function bermasalahStatusToWire(s: finance.BermasalahStatusView): BermasalahStatusWire {
  return {
    transaction_id: s.transactionId,
    flagged: s.flagged,
    finance_vote: s.financeVote,
    account_vote: s.accountVote,
    director_vote: s.directorVote,
    escalated: s.escalated,
    votes: s.votes.map((v) => ({
      division: v.division,
      decision: v.decision,
      note: v.note,
      actor: v.actor,
      created_at: v.createdAt.toISOString(),
    })),
  };
}

/**
 * One filed transaction change (M5-OA-7) as web-internal's
 * `SchemeChangeRequest` expects it. Every amount — including the ones inside
 * `schedule` — is pre-formatted `Rp. X.XXX.XXX,00` like the rest of M5 (rule
 * #7), because this body is only ever RENDERED. A re-filing does not echo it
 * back: the form posts freshly typed plain numbers, which the server re-parses.
 */
export interface SchemeChangeScheduleItemWire {
  amount: string;
  due_date: string;
}

export interface SchemeChangeRequestWire {
  id: string;
  transaction_id: string;
  from_scheme: string;
  to_scheme: string;
  schedule: SchemeChangeScheduleItemWire[];
  amount_outstanding: string;
  reason: string;
  status: string;
  decision_note: string;
  requested_by: string;
  resolved_by: string;
  resolved_at: string | null;
  created_at: string;
  // Joined context — present only on the queue projection, always emitted so a
  // missing key never blanks the page (O43 house stance).
  client_id: string;
  toko: string;
  total_agreed_value: string;
  payment_status: string;
  requested_by_nama: string;
  resolved_by_nama: string;
}

export function schemeChangeRequestToWire(
  r: finance.SchemeChangeRequest | finance.SchemeChangeQueueRow,
): SchemeChangeRequestWire {
  const q = r as finance.SchemeChangeQueueRow;
  return {
    id: r.id,
    transaction_id: r.transactionId,
    from_scheme: r.fromScheme,
    to_scheme: r.toScheme,
    schedule: r.schedule.map((s) => ({ amount: idr(s.amount), due_date: s.dueDate })),
    amount_outstanding: idr(r.amountOutstanding),
    reason: r.reason,
    status: r.status,
    decision_note: r.decisionNote,
    requested_by: r.requestedBy,
    resolved_by: r.resolvedBy,
    resolved_at: r.resolvedAt ? r.resolvedAt.toISOString() : null,
    created_at: r.createdAt.toISOString(),
    client_id: q.clientId ?? '',
    toko: q.toko ?? '',
    total_agreed_value: q.totalAgreedValue ? idr(q.totalAgreedValue) : '',
    payment_status: q.paymentStatus ?? '',
    requested_by_nama: q.requestedByNama ?? '',
    resolved_by_nama: q.resolvedByNama ?? '',
  };
}

/** One reminder row as web-internal's `ReminderRow` expects it. */
export interface ReminderRowWire {
  client_id: string;
  toko: string;
  transaction_id: string;
  installment_id: string;
  installment_no: number;
  amount: string;
  due_date: string;
  status: string;
  days_overdue: number;
  label: string;
}

/** One outstanding-no-due-date row as web-internal's `OutstandingRow` expects it. */
export interface OutstandingRowWire {
  client_id: string;
  toko: string;
  transaction_id: string;
  amount_outstanding: string;
}

/** The reminder dashboard as web-internal's `RemindersResponse` expects it. */
/** Satu baris Rekap Selisih Pembayaran (2026-12-02) — web-internal `SelisihPembayaranRow`. */
export interface SelisihPembayaranRowWire {
  verification_id: string;
  transaction_id: string;
  client_id: string;
  toko: string;
  installment_id: string | null;
  installment_no: number | null;
  received_date: string;
  tagihan: string;
  diterima: string;
  selisih: string;
  diputuskan_oleh: string;
  diputuskan_oleh_nama: string | null;
  diputuskan_pada: string;
}

/** GET /finance/selisih-pembayaran — web-internal `RekapSelisihPembayaran`. */
export interface RekapSelisihPembayaranWire {
  periode: string;
  rows: SelisihPembayaranRowWire[];
  total_selisih: string;
  jumlah: number;
}

/** Nominal dikirim sudah ber-format IDR (aturan rumah #7), seperti TransactionWire. */
export function rekapSelisihPembayaranToWire(r: finance.RekapSelisihPembayaran): RekapSelisihPembayaranWire {
  return {
    periode: r.periode,
    rows: r.rows.map((x) => ({
      verification_id: x.verificationId,
      transaction_id: x.transactionId,
      client_id: x.clientId,
      toko: x.toko,
      installment_id: x.installmentId,
      installment_no: x.installmentNo,
      received_date: x.receivedDate,
      tagihan: idr(x.tagihan),
      diterima: idr(x.diterima),
      selisih: idr(x.selisih),
      diputuskan_oleh: x.diputuskanOleh,
      diputuskan_oleh_nama: x.diputuskanOlehNama,
      diputuskan_pada: x.diputuskanPada.toISOString(),
    })),
    total_selisih: idr(r.totalSelisih),
    jumlah: r.rows.length,
  };
}

export interface RemindersWire {
  reminders: ReminderRowWire[];
  outstanding_no_due_date: OutstandingRowWire[];
}

/**
 * Maps the reminder dashboard. The domain splits overdue/upcoming; Go's wire
 * shape is ONE `reminders` list, overdue first (most-overdue leading) then
 * upcoming — so they are concatenated in that order here, not exposed as two
 * keys. The route used to hand the FE the raw camelCase
 * `{overdue, upcoming, outstandingNoDueDate}`, which matched none of the three
 * keys the reminders page reads.
 */
export function remindersToWire(d: finance.ReminderDashboard): RemindersWire {
  const row = (r: finance.ReminderRow): ReminderRowWire => ({
    client_id: r.clientId,
    toko: r.toko,
    transaction_id: r.transactionId,
    installment_id: r.installmentId,
    installment_no: r.installmentNo,
    // House IDR at the boundary, like Go's `reminderViews` (`.Format()`) — the
    // reminders page prints this raw, so an unformatted decimal shows up as
    // "15000000.00" next to a Bahasa Indonesia overdue label (rule #7).
    amount: idr(r.amount),
    // WIB calendar date, matching Go's Format("2006-01-02") and the FE contract
    // (`// YYYY-MM-DD`). NOT toISOString(): `installments.due_date` is a `date`
    // column, and RFC3339 renders as "2026-07-30T00:00:00.000Z" on a page that
    // prints the value raw. `tz.daysBetween(due_date, today)` drives daysOverdue,
    // so the date shown must be the same calendar date the overdue count used.
    due_date: r.dueDate ? tz.dateString(r.dueDate) : '',
    status: r.status,
    days_overdue: r.daysOverdue,
    label: r.label,
  });
  return {
    reminders: [...d.overdue, ...d.upcoming].map(row),
    outstanding_no_due_date: d.outstandingNoDueDate.map((o) => ({
      client_id: o.clientId,
      toko: o.toko,
      transaction_id: o.transactionId,
      amount_outstanding: idr(o.amountOutstanding), // Go outstandingViews: .Format()
    })),
  };
}

/** The reminder-scan tally as web-internal's finance `ScanResult` expects it. */
export interface FinanceScanResultWire {
  overdue_flagged: number;
  h3_reminders_sent: number;
  contract_flags_raised: number;
}

/**
 * Maps the reminder-scan tally — a 1:1 port of Go's `ScanResult` json tags, and
 * the three keys the finance page reads. Two things were wrong before: the route
 * nested the tally under a `summary` key Go has no equivalent of, and the domain's
 * four camelCase counters share no name with the wire's three.
 *
 * The domain's `overdueNotified` deliberately does NOT cross the wire: Go's
 * `OverdueFlagged` counts installments actually TRANSITIONED to [Jatuh Tempo]
 * (its `fireOverdue` returns true only then), which is `markedOverdue` here. Go
 * has no separate notification counter, and inventing a fourth wire key would be
 * a field the PRD never defined.
 */
export function financeScanResultToWire(s: finance.ScanSummary): FinanceScanResultWire {
  return {
    overdue_flagged: s.markedOverdue,
    h3_reminders_sent: s.upcomingNotified,
    contract_flags_raised: s.contractFlagged,
  };
}

/** GET /services/hold-requests row — the "Perlu Persetujuan Saya" Hold Service queue (T-2b). */
export interface PendingHoldRequestWire {
  service_id: string;
  client_id: string;
  toko: string;
  nama_pic: string;
  service_name: string;
  owner_am: string | null;
  owner_am_nama: string;
  updated_at: string;
  /** Alasan wajib yang diketik AM saat mengajukan hold (dari audit `service_hold_requested`). */
  reason: string;
  requested_by: string;
  requested_by_nama: string;
}

export function pendingHoldRequestToWire(r: client.PendingHoldRequest): PendingHoldRequestWire {
  return {
    service_id: r.serviceId, client_id: r.clientId, toko: r.toko, nama_pic: r.namaPic, service_name: r.serviceName,
    owner_am: r.ownerAm, owner_am_nama: r.ownerAmNama, updated_at: r.updatedAt.toISOString(),
    reason: r.reason, requested_by: r.requestedBy, requested_by_nama: r.requestedByNama,
  };
}

/** GET /services/closure-requests row — the SPV Account's "Perlu Persetujuan Saya" Closure queue (O75). */
export interface PendingClosureRequestWire {
  service_id: string;
  client_id: string;
  toko: string;
  nama_pic: string;
  service_name: string;
  owner_am: string | null;
  owner_am_nama: string;
  updated_at: string;
  /** Alasan wajib yang diketik AM saat mengajukan penutupan (dari audit `service_closure_requested`). */
  reason: string;
  requested_by: string;
  requested_by_nama: string;
}

export function pendingClosureRequestToWire(r: client.PendingClosureRequest): PendingClosureRequestWire {
  return {
    service_id: r.serviceId, client_id: r.clientId, toko: r.toko, nama_pic: r.namaPic, service_name: r.serviceName,
    owner_am: r.ownerAm, owner_am_nama: r.ownerAmNama, updated_at: r.updatedAt.toISOString(),
    reason: r.reason, requested_by: r.requestedBy, requested_by_nama: r.requestedByNama,
  };
}

/** GET /services/void-requests row — the "Perlu Persetujuan Saya" Void Service queue (T-2d). */
export interface PendingVoidRequestWire {
  service_id: string;
  client_id: string;
  toko: string;
  nama_pic: string;
  service_name: string;
  owner_am: string | null;
  owner_am_nama: string;
  updated_at: string;
  /** Alasan wajib yang diketik pengaju saat mengajukan void (dari audit `service_void_requested`). */
  reason: string;
  requested_by: string;
  requested_by_nama: string;
  /** `[In Execution]` atau `[On Hold]` — origin request ini, dari lookback audit yang sama. */
  origin_status: string;
}

export function pendingVoidRequestToWire(r: client.PendingVoidRequest): PendingVoidRequestWire {
  return {
    service_id: r.serviceId, client_id: r.clientId, toko: r.toko, nama_pic: r.namaPic, service_name: r.serviceName,
    owner_am: r.ownerAm, owner_am_nama: r.ownerAmNama, updated_at: r.updatedAt.toISOString(),
    reason: r.reason, requested_by: r.requestedBy, requested_by_nama: r.requestedByNama,
    origin_status: r.originStatus,
  };
}

// --- M4 service void (Go module4_client.VoidResult) ---

/** The void cascade result as web-internal's `VoidResult` (lib/clients.ts) expects it. */
export interface VoidResultWire {
  service_id: string;
  voided_briefs: string[];
  skipped_approved_briefs: string[];
}

/**
 * Maps the void cascade result. The route used to hand the FE the raw camelCase
 * domain object, so all three keys read `undefined` — including the list of
 * [Approved] briefs the void deliberately left standing, which is the one thing
 * the actor needs to see afterwards.
 */
export function voidResultToWire(v: client.VoidResult): VoidResultWire {
  return {
    service_id: v.serviceId,
    voided_briefs: v.voidedBriefs,
    skipped_approved_briefs: v.skippedApprovedBriefs,
  };
}

// --- Sprint-0 demo task (Go internal/demo.Task) ---

/** A demo task as web-internal's `DemoTask` / `DemoTaskDetail.task` expects it. */
export interface DemoTaskWire {
  id: string;
  title: string;
  description: string;
  division: string;
  status: string;
  created_by: string;
  created_at: string;
}

export function demoTaskToWire(t: demo.Task): DemoTaskWire {
  return {
    id: t.id,
    title: t.title,
    description: t.description,
    division: t.division,
    status: t.status,
    created_by: t.createdBy,
    created_at: t.createdAt.toISOString(),
  };
}

/** GET /demo-tasks/{id} — web-internal's `DemoTaskDetail` (lib/types.ts). */
export interface DemoTaskDetailWire {
  task: DemoTaskWire;
  allowed_transitions: string[];
  audit: AuditEntryWire[];
}

/**
 * Maps the demo-task detail — a 1:1 port of Go's handleGetDemoTask envelope.
 *
 * All three keys are mandatory, not decoration: the page destructures
 * `{task, allowed_transitions, audit}` and immediately reads
 * `allowed_transitions.length` and `findPendingBlockRequest(audit)`. Sending only
 * `{task}` left both undefined, so the page threw a TypeError instead of merely
 * rendering empty — the loudest failure mode in the whole O43 class.
 */
export function demoTaskDetailToWire(
  task: demo.Task,
  allowed: string[],
  trail: audit.AuditEntry[],
): DemoTaskDetailWire {
  return {
    task: demoTaskToWire(task),
    allowed_transitions: allowed,
    audit: trail.map(auditEntryToWire),
  };
}

// --- Cross-module audit trail (Go audit.Entry) ---

/** One audit entry as web-internal's `AuditEntry` (lib/types.ts) expects it. */
/**
 * clientLog.ClientLogEntry → wire (GET /clients/{id}/activity-log,
 * LOG-AKTIVITAS-KLIEN). Seluruh kunci selalu dikirim; json mentah apa adanya.
 */
export interface ClientLogEntryWire {
  id: number;
  entity_type: string;
  entity_id: string;
  actor_employee_id: string;
  actor_nama: string;
  action: string;
  before_json: unknown;
  after_json: unknown;
  created_at: string;
}

export function clientLogEntryToWire(e: clientLog.ClientLogEntry): ClientLogEntryWire {
  return {
    id: e.id,
    entity_type: e.entityType,
    entity_id: e.entityId,
    actor_employee_id: e.actorEmployeeId,
    actor_nama: e.actorNama,
    action: e.action,
    before_json: e.beforeJson ?? null,
    after_json: e.afterJson ?? null,
    created_at: e.createdAt.toISOString(),
  };
}

export interface AuditEntryWire {
  entity_type: string;
  entity_id: string;
  actor_employee_id: string;
  action: string;
  before_json: unknown;
  after_json: unknown;
  created_at: string;
}

/** Maps a domain AuditEntry to the wire shape. */
export function auditEntryToWire(e: audit.AuditEntry): AuditEntryWire {
  return {
    entity_type: e.entityType,
    entity_id: e.entityId,
    actor_employee_id: e.actorEmployeeId,
    action: e.action,
    before_json: e.beforeJson,
    after_json: e.afterJson,
    created_at: e.createdAt.toISOString(),
  };
}

// --- M1 Marketing bulk import (Go BulkReport / BulkRowResult) ---

/** Per-row verdict as web-internal's `BulkRowResult` expects it. */
export interface BulkRowResultWire {
  row_number: number;
  lead_name: string;
  phone_number: string;
  imported: boolean;
  reopened: boolean;
  lead_id: string;
  reason: string;
}

/** The bulk-import report as web-internal's `BulkReport` expects it. */
export interface BulkReportWire {
  imported: number;
  rejected: number;
  summary: string;
  rows: BulkRowResultWire[];
  rejections: BulkRowResultWire[];
}

/**
 * Maps the bulk-import report. `summary` and `rejections` are part of the body
 * (Go computes them in the handler from BulkReport methods), not client-derived —
 * the FE renders the summary line verbatim and offers `rejections` as the
 * downloadable reject list (M1 §3 Flow 7).
 */
export function bulkReportToWire(r: leads.BulkReport): BulkReportWire {
  const row = (v: leads.BulkRowResult): BulkRowResultWire => ({
    row_number: v.rowNumber,
    lead_name: v.leadName,
    phone_number: v.phoneNumber,
    imported: v.imported,
    reopened: v.reopened,
    lead_id: v.leadId,
    reason: v.reason,
  });
  return {
    imported: r.imported,
    rejected: r.rejected,
    summary: r.summary,
    rows: r.rows.map(row),
    rejections: r.rejections.map(row),
  };
}

// --- M0 §5 negotiation proposal lines (request body → domain) ---

/** One `lines[]` entry on the negotiation / resubmit / Edit Service bodies. */
export interface ProposalLineBody {
  master_service_id?: string;
  proposed_price?: string;
  commission_rule?: string;
  payment_terms?: string;
  quantity?: number;
  amount?: string;
  /** FS-6b — the tenor in months, when the catalog offers several. */
  durasi_bulan?: number | null;
  /** PR-5 — which of the form's checked platforms this line sells on; omitted ⇒ the checklist's first. */
  platform?: string;
}

/**
 * toProposalLines maps proposal-line bodies to domain lines, shared by the three
 * routes that accept them (`/negotiation`, `/negotiation/resubmit`, `/services`).
 *
 * `proposed_price` / `commission_rule` are passed through UNTOUCHED including the
 * empty string, because empty is meaningful: it is what tells the domain "price
 * this line from the MSL at standard terms" (sales.isCustomLine). Defaulting them
 * to anything else would turn a standard line into a custom one and, on the
 * no-negotiation path, get the whole submission refused.
 */
export function toProposalLines(rows: ProposalLineBody[] | undefined): sales.ProposalLine[] {
  return (rows ?? []).map((l) => ({
    masterServiceId: l.master_service_id ?? '',
    proposedPrice: l.proposed_price ?? '',
    commissionRule: l.commission_rule ?? '',
    paymentTerms: l.payment_terms,
    quantity: l.quantity,
    amount: l.amount,
    // FS-6b: passed through UNTOUCHED, `undefined` included. Defaulting it to
    // anything — 0, or the version's own duration — would turn "no tenor
    // chosen" into a choice, and the whole point of the nullable snapshot
    // column is that those two are different facts.
    durasiBulan: l.durasi_bulan,
    platform: l.platform,
  }));
}

// --- M0 §3 batch lead registration (QA revisi 2026-08-07) ---

/** Per-row verdict as web-internal's `BatchRegisterRowResult` expects it. */
export interface BatchRegisterRowResultWire {
  row_number: number;
  lead_name: string;
  phone_number: string;
  registered: boolean;
  lead_id: string;
  attempt_id: string;
  notice: string;
  reason: string;
}

/** The batch-registration report as web-internal's `BatchRegisterReport` expects it. */
export interface BatchRegisterReportWire {
  registered: number;
  rejected: number;
  summary: string;
  rows: BatchRegisterRowResultWire[];
  rejections: BatchRegisterRowResultWire[];
}

/**
 * Maps the batch-registration report. Every field is emitted explicitly — a
 * MISSING key is worse than a null one here (CLAUDE.md §camelCase boundary): the
 * page renders `notice` / `reason` per row, and an omitted `registered` would read
 * as `false` and paint a successful row as rejected.
 */
export function batchRegisterReportToWire(r: leads.BatchRegisterReport): BatchRegisterReportWire {
  const row = (v: leads.BatchRegisterRowResult): BatchRegisterRowResultWire => ({
    row_number: v.rowNumber,
    lead_name: v.leadName,
    phone_number: v.phoneNumber,
    registered: v.registered,
    lead_id: v.leadId,
    attempt_id: v.attemptId,
    notice: v.notice,
    reason: v.reason,
  });
  return {
    registered: r.registered,
    rejected: r.rejected,
    summary: r.summary,
    rows: r.rows.map(row),
    rejections: r.rejections.map(row),
  };
}

/** One logged prospect activity — web-internal's `ActivityRow`. */
export interface ActivityWire {
  id: string;
  attempt_id: string;
  lead_id: string;
  activity_type: string;
  occurred_at: string;
  summary: string;
  created_by: string;
  created_by_nama: string;
  created_at: string;
}

/** Maps one activity log entry (ACT-). */
export function activityToWire(a: activity.Activity): ActivityWire {
  return {
    id: a.id,
    attempt_id: a.attemptId,
    lead_id: a.leadId,
    activity_type: a.activityType,
    occurred_at: a.occurredAt.toISOString(),
    summary: a.summary,
    created_by: a.createdBy,
    created_by_nama: a.createdByNama,
    created_at: a.createdAt.toISOString(),
  };
}

/** One logged daily activity (DACT-, F-6) — web-internal's `DailyActivityRow`. */
export interface DailyActivityWire {
  id: string;
  employee_id: string;
  employee_nama: string;
  /** F-6c — jabatan HRIS pelaku (label filter Riwayat), null kalau tak terpetakan. */
  employee_jabatan: string | null;
  divisi: string;
  activity_type: string;
  activity_date: string;
  jam_mulai: string;
  jam_selesai: string | null;
  keterangan: string;
  bukti_pelaksanaan: string | null;
  created_at: string;
  /** F-6b — id of the row this one corrects, or null for an original entry. */
  koreksi_dari: string | null;
  /** F-6b — id of the row that corrects this one, or null if still current. */
  dikoreksi_oleh: string | null;
}

/** Maps one daily activity log entry (DACT-). */
export function dailyActivityToWire(a: dailyactivity.DailyActivity): DailyActivityWire {
  return {
    id: a.id,
    employee_id: a.employeeId,
    employee_nama: a.employeeNama,
    employee_jabatan: a.employeeJabatan,
    divisi: a.divisi,
    activity_type: a.activityType,
    activity_date: a.activityDate,
    jam_mulai: a.jamMulai,
    jam_selesai: a.jamSelesai,
    keterangan: a.keterangan,
    bukti_pelaksanaan: a.buktiPelaksanaan,
    created_at: a.createdAt.toISOString(),
    koreksi_dari: a.koreksiDari,
    dikoreksi_oleh: a.dikoreksiOleh,
  };
}

/** The derived effort rollup for one attempt — web-internal's `EffortSummary`. */
export interface EffortSummaryWire {
  attempt_id: string;
  total: number;
  by_type: Record<string, number>;
  last_activity_at: string | null;
}

/**
 * Maps the effort rollup. `last_activity_at` is sent as an EXPLICIT null when
 * there is no activity yet — a missing key would render the panel blank rather
 * than "belum ada aktivitas" (CLAUDE.md: kunci yang HILANG lebih berbahaya
 * daripada null).
 */
export function effortToWire(e: activity.EffortSummary): EffortSummaryWire {
  return {
    attempt_id: e.attemptId,
    total: e.total,
    by_type: e.byType,
    last_activity_at: e.lastActivityAt === null ? null : e.lastActivityAt.toISOString(),
  };
}

/**
 * module6C.Gate + its G-A context — the plan-gate determination for one Service.
 *
 * Every optional field is sent as an EXPLICIT null, including the whole `gate`
 * object when no determination exists yet: "belum ditentukan" is precisely the
 * state the form must react to, and a missing key renders the panel blank while
 * the route answers 200 (the O43 failure mode).
 *
 * `pemicu_*` are sent as-is rather than recomputed client-side. They are the
 * STORED triggers (M6C §10) — the numbers that actually fired when the decision
 * was made, which is what makes an old decision auditable after a threshold
 * change.
 */
export interface PlanGateTriggerWire {
  kode: string;
  label: string;
  dasar: string;
}

/** GB-8 — the four fields the no-Plan path leaves behind. Named (not inline)
 *  so the shape guard can follow it to `account.ts::AssignmentSummary`. */
export interface PlanGateAssignmentSummaryWire {
  deliverable: string;
  deadline: string;
  divisi_pic: string;
  hasil_diharapkan: string;
}

export interface PlanGateWire {
  service_id: string;
  tier_katalog: string;
  divisi_terlibat: string[];
  deliverable: string;
  kuota_per_periode: number | null;
  durasi_bulan: number | null;
  berulang: boolean;
  nilai_per_bulan: string | null;
  target_angka_jenis: string | null;
  target_angka_nilai: string | null;
  sequence_dependency: boolean;
  laporan_periodik: boolean;
  floor_price: unknown | null;
  pemicu_keras: PlanGateTriggerWire[];
  pemicu_lunak: PlanGateTriggerWire[];
  config_version_no: number;
  rekomendasi: string;
  keputusan_am: string;
  kesesuaian: string;
  alasan: string | null;
  pemantauan_alternatif: string | null;
  tanggal_tinjau_ulang: string;
  ringkasan_penugasan: PlanGateAssignmentSummaryWire | null;
  plan_id: string | null;
  decided_by: string;
  decided_at: string;
}

export function planGateToWire(g: plangate.Gate): PlanGateWire {
  return {
    service_id: g.serviceId,
    tier_katalog: g.tierKatalog,
    divisi_terlibat: g.divisiTerlibat,
    deliverable: g.deliverable,
    kuota_per_periode: g.kuotaPerPeriode,
    durasi_bulan: g.durasiBulan,
    berulang: g.berulang,
    nilai_per_bulan: g.nilaiPerBulan,
    target_angka_jenis: g.targetJenis,
    target_angka_nilai: g.targetNilai,
    sequence_dependency: g.sequenceDependency,
    laporan_periodik: g.laporanPeriodik,
    floor_price: g.floorPrice ?? null,
    pemicu_keras: g.pemicuKeras,
    pemicu_lunak: g.pemicuLunak,
    config_version_no: g.configVersionNo,
    rekomendasi: g.rekomendasi,
    keputusan_am: g.keputusanAm,
    kesesuaian: g.kesesuaian,
    alasan: g.alasan,
    pemantauan_alternatif: g.pemantauanAlternatif,
    tanggal_tinjau_ulang: g.tanggalTinjauUlang,
    ringkasan_penugasan:
      g.ringkasanPenugasan === null
        ? null
        : {
            deliverable: g.ringkasanPenugasan.deliverable,
            deadline: g.ringkasanPenugasan.deadline,
            divisi_pic: g.ringkasanPenugasan.divisiPic,
            hasil_diharapkan: g.ringkasanPenugasan.hasilDiharapkan,
          },
    plan_id: g.planId,
    decided_by: g.decidedBy,
    decided_at: g.decidedAt,
  };
}

export interface PlanGateConfigWire {
  version_no: number;
  kuota_threshold: number;
  nilai_threshold: string;
  durasi_threshold_bulan: number;
  notif_join_threshold: string;
}

export interface PlanGateContextWire {
  service_id: string;
  service_name: string;
  client_id: string;
  toko: string | null;
  tier_katalog: string;
  standard_price: string;
  frequency: string | null;
  unit: string | null;
  min_qty: number | null;
  category: string | null;
  plan_satuan_status: string;
  ada_kontrak_full_management: boolean;
  config: PlanGateConfigWire;
  gate: PlanGateWire | null;
  requires_plan: boolean;
  perlu_penentuan: boolean;
}

export function planGateContextToWire(c: plangate.GateContext): PlanGateContextWire {
  return {
    service_id: c.serviceId,
    service_name: c.serviceName,
    client_id: c.clientId,
    toko: c.toko,
    tier_katalog: c.tierKatalog,
    standard_price: c.standardPrice,
    frequency: c.frequency,
    unit: c.unit,
    min_qty: c.minQty,
    category: c.category,
    plan_satuan_status: c.planSatuanStatus,
    ada_kontrak_full_management: c.adaKontrakFullManagement,
    config: {
      version_no: c.config.versionNo,
      kuota_threshold: c.config.kuotaThreshold,
      nilai_threshold: c.config.nilaiThreshold,
      durasi_threshold_bulan: c.config.durasiThresholdBulan,
      notif_join_threshold: c.config.notifJoinThreshold,
    },
    gate: c.gate === null ? null : planGateToWire(c.gate),
    requires_plan: c.requiresPlan,
    perlu_penentuan: c.perluPenentuan,
  };
}

/** The live recommendation preview (GB-1/GB-2) with no write. */
export interface PlanGateRecommendationWire {
  pemicu_keras: PlanGateTriggerWire[];
  pemicu_lunak: PlanGateTriggerWire[];
  rekomendasi: string;
  ringkasan: string;
}

export function planGateRecommendationToWire(
  r: plangate.Recommendation,
): PlanGateRecommendationWire {
  return {
    pemicu_keras: r.pemicuKeras,
    pemicu_lunak: r.pemicuLunak,
    rekomendasi: r.rekomendasi,
    ringkasan: r.ringkasan,
  };
}

/**
 * Inbound counterpart for the GB-8 summary: wire (snake_case) → domain
 * (camelCase).
 *
 * This exists because it was missing, and the HTTP walk caught it: the
 * plan-gate routes handed `b.ringkasan_penugasan` straight into the domain,
 * whose `AssignmentSummary` reads `divisiPic`/`hasilDiharapkan`. Every field
 * arrived `undefined`, so a de-escalation that DID carry a complete summary was
 * rejected with `[ringkasan penugasan wajib diisi untuk jalur tanpa Plan]` — a
 * validation error blaming the caller for a translation the route never did.
 *
 * Returns null for a missing or non-object body value; the domain's own GB-8
 * completeness check then produces the BI message, so a partial summary is still
 * rejected here rather than silently stored half-filled.
 */
export function assignmentSummaryFromWire(
  v: unknown,
): plangate.AssignmentSummary | null {
  if (v === null || typeof v !== 'object') return null;
  const r = v as Partial<PlanGateAssignmentSummaryWire>;
  return {
    deliverable: r.deliverable ?? '',
    deadline: r.deadline ?? '',
    divisiPic: r.divisi_pic ?? '',
    hasilDiharapkan: r.hasil_diharapkan ?? '',
  };
}

// ===========================================================================
// Module 6B — Plan (PLAN-) — RAB-14/15 route surface.
// ===========================================================================
//
// The M6B domain (`plan.ts`) shipped its write functions before any HTTP surface
// (RAB-15). Every route that returns a domain object crosses the camelCase→wire
// boundary HERE — a route emitting a raw `Plan`/`PlanRow` is the O43 blank-page
// bug (200 with keys the FE cannot read). Each converter names its FE counterpart
// in `web-internal/src/lib/plan.ts`; shape-parity pairs the two mechanically.

/** The PLAN- period header (Section P-A). Serves `plan.ts::Plan`. */
export interface PlanWire {
  id: string;
  lingkup: string;
  contract_id: string | null;
  client_id: string;
  strategi_id: string | null;
  periode_no: number;
  tanggal_mulai: string;
  tanggal_akhir: string;
  jumlah_minggu: number;
  status: string;
  catatan_pembuka: string | null;
  created_at: string;
  updated_at: string;
  created_by: string;
}

export function planToWire(p: plan.Plan): PlanWire {
  return {
    id: p.id,
    lingkup: p.lingkup,
    contract_id: p.contractId,
    client_id: p.clientId,
    strategi_id: p.strategiId,
    periode_no: p.periodeNo,
    tanggal_mulai: p.tanggalMulai,
    tanggal_akhir: p.tanggalAkhir,
    jumlah_minggu: p.jumlahMinggu,
    status: p.status,
    catatan_pembuka: p.catatanPembuka,
    created_at: p.createdAt,
    updated_at: p.updatedAt,
    created_by: p.createdBy,
  };
}

/** A per-channel target (Section P-B / Rule 9). Serves `plan.ts::PlanTarget`. */
export interface PlanTargetWire {
  plan_id: string;
  channel: string;
  metric: string;
  nilai_strategi: number;
  nilai_dipakai: number;
  arah: string;
  persen_perubahan: number;
  alasan: string | null;
  bukti_file: string | null;
  status_persetujuan: string | null;
}

export function planTargetToWire(t: plan.PlanTarget): PlanTargetWire {
  return {
    plan_id: t.planId,
    channel: t.channel,
    metric: t.metric,
    nilai_strategi: t.nilaiStrategi,
    nilai_dipakai: t.nilaiDipakai,
    arah: t.arah,
    persen_perubahan: t.persenPerubahan,
    alasan: t.alasan,
    bukti_file: t.buktiFile,
    status_persetujuan: t.statusPersetujuan,
  };
}

/** One work-row (Section P-C). Serves `plan.ts::PlanRow`. */
export interface PlanRowWire {
  id: number;
  plan_id: string;
  channel: string;
  pilar: string;
  strategi_pillar_id: number | null;
  service_id: string | null;
  di_luar_strategi: boolean;
  di_luar_service: boolean;
  di_luar_alasan: string | null;
  aksi: string;
  sku_sasaran: unknown[];
  kuota: number;
  satuan: string;
  satuan_kategori: string;
  budget: number | null;
  divisi_pic: string;
  minggu_sasaran: number[];
  prioritas: string;
  hasil_diharapkan: string;
  prasyarat: string | null;
  instruksi_brief: string | null;
  status_baris: string;
  status_baris_alasan: string | null;
  visibilitas: string;
  keberatan_kapasitas: boolean;
  keberatan_alasan: string | null;
  terbawa: boolean;
  periode_asal_id: string | null;
  keputusan_carryover: string | null;
}

export function planRowToWire(r: plan.PlanRow): PlanRowWire {
  return {
    id: r.id,
    plan_id: r.planId,
    channel: r.channel,
    pilar: r.pilar,
    strategi_pillar_id: r.strategiPillarId,
    service_id: r.serviceId,
    di_luar_strategi: r.diLuarStrategi,
    di_luar_service: r.diLuarService,
    di_luar_alasan: r.diLuarAlasan,
    aksi: r.aksi,
    sku_sasaran: r.skuSasaran,
    kuota: r.kuota,
    satuan: r.satuan,
    satuan_kategori: r.satuanKategori,
    budget: r.budget,
    divisi_pic: r.divisiPic,
    minggu_sasaran: r.mingguSasaran,
    prioritas: r.prioritas,
    hasil_diharapkan: r.hasilDiharapkan,
    prasyarat: r.prasyarat,
    instruksi_brief: r.instruksiBrief,
    status_baris: r.statusBaris,
    status_baris_alasan: r.statusBarisAlasan,
    visibilitas: r.visibilitas,
    keberatan_kapasitas: r.keberatanKapasitas,
    keberatan_alasan: r.keberatanAlasan,
    terbawa: r.terbawa,
    periode_asal_id: r.periodeAsalId,
    keputusan_carryover: r.keputusanCarryover,
  };
}

/** One weekly-distribution cell (Section P-D). Serves `plan.ts::PlanRowWeek`. */
export interface PlanRowWeekWire {
  id: number;
  plan_row_id: number;
  minggu_no: number;
  kuota: number;
}

export function planRowWeekToWire(w: plan.PlanRowWeek): PlanRowWeekWire {
  return {
    id: w.id,
    plan_row_id: w.planRowId,
    minggu_no: w.mingguNo,
    kuota: w.kuota,
  };
}

/** A per-channel actual (Section P-E, hybrid). Serves `plan.ts::PlanActual`. */
export interface PlanActualWire {
  plan_id: string;
  channel: string;
  metric: string;
  sumber: string;
  nilai: number;
  file_bukti: string | null;
  tanggal_ambil: string | null;
  sengketa: string | null;
}

export function planActualToWire(a: plan.PlanActual): PlanActualWire {
  return {
    plan_id: a.planId,
    channel: a.channel,
    metric: a.metric,
    sumber: a.sumber,
    nilai: a.nilai,
    file_bukti: a.fileBukti,
    tanggal_ambil: a.tanggalAmbil,
    sengketa: a.sengketa,
  };
}

// RAB-16 — one-click Brief inheritance result. `created` reuses `briefToWire`
// (a Brief born from a plan_row is a Brief like any other); `skipped` reports
// every row NOT briefed, with a machine reason code the page renders itself.
export interface BriefInheritSkipWire {
  plan_row_id: number;
  reason: string;
}

export interface BriefInheritResultWire {
  created: BriefWire[];
  skipped: BriefInheritSkipWire[];
}

export function briefInheritResultToWire(r: briefInherit.BriefInheritResult): BriefInheritResultWire {
  return {
    created: r.created.map(briefToWire),
    skipped: r.skipped.map((s) => ({ plan_row_id: s.planRowId, reason: s.reason })),
  };
}

/** The period close review (Section P-F). Serves `plan.ts::PlanReview`. */
export interface PlanReviewWire {
  plan_id: string;
  yang_jalan: string | null;
  yang_tidak_jalan: string | null;
  diagnosa_gap: string | null;
  diagnosa_gap_bukti: string | null;
  rekomendasi: string | null;
  perlu_revisi: boolean | null;
  materi_klien: string | null;
}

export function planReviewToWire(r: plan.PlanReview): PlanReviewWire {
  return {
    plan_id: r.planId,
    yang_jalan: r.yangJalan,
    yang_tidak_jalan: r.yangTidakJalan,
    diagnosa_gap: r.diagnosaGap,
    diagnosa_gap_bukti: r.diagnosaGapBukti,
    rekomendasi: r.rekomendasi,
    perlu_revisi: r.perluRevisi,
    materi_klien: r.materiKlien,
  };
}

/** One auto-raised deviation flag (Section P-G). Serves `plan.ts::PlanFlag`. */
export interface PlanFlagWire {
  id: number;
  plan_id: string;
  plan_row_id: number | null;
  jenis: string;
  detail: string | null;
  ack_spv_oleh: string | null;
  ack_spv_pada: string | null;
}

export function planFlagToWire(f: plan.PlanFlag): PlanFlagWire {
  return {
    id: f.id,
    plan_id: f.planId,
    plan_row_id: f.planRowId,
    jenis: f.jenis,
    detail: f.detail,
    ack_spv_oleh: f.ackSpvOleh,
    ack_spv_pada: f.ackSpvPada,
  };
}

/** A Brief already produced from one `plan_row` (RAB-16). Serves `plan.ts::PlanRowBrief`. */
export interface PlanRowBriefWire {
  plan_row_id: number;
  brief_id: string;
  status: string;
  assigned_division: string;
}

function planRowBriefToWire(b: plan.PlanRowBrief): PlanRowBriefWire {
  return {
    plan_row_id: b.planRowId,
    brief_id: b.briefId,
    status: b.status,
    assigned_division: b.assignedDivision,
  };
}

/**
 * The whole period bundle a Plan page renders in one load (Section P-A…P-G).
 * Serves `plan.ts::PlanDetail`. Every child list crosses its own named converter
 * so shape-parity follows each nested interface — a raw domain child here would
 * be the O43 blank-page bug one level down.
 */
export interface PlanDetailWire {
  plan: PlanWire;
  targets: PlanTargetWire[];
  rows: PlanRowWire[];
  weeks: PlanRowWeekWire[];
  actuals: PlanActualWire[];
  review: PlanReviewWire | null;
  flags: PlanFlagWire[];
  defisit_terbawa: number;
  briefs: PlanRowBriefWire[];
}

export function planDetailToWire(d: plan.PlanDetail): PlanDetailWire {
  return {
    plan: planToWire(d.plan),
    targets: d.targets.map(planTargetToWire),
    rows: d.rows.map(planRowToWire),
    weeks: d.weeks.map(planRowWeekToWire),
    actuals: d.actuals.map(planActualToWire),
    review: d.review === null ? null : planReviewToWire(d.review),
    flags: d.flags.map(planFlagToWire),
    defisit_terbawa: d.defisitTerbawa,
    briefs: d.briefs.map(planRowBriefToWire),
  };
}

// ===========================================================================
// Module 6A — Vendor (VND-) and Strategi (STRG-).
// ===========================================================================
//
// Every field is listed explicitly, including the nulls. A MISSING key is worse
// than a null one (CLAUDE.md): the page renders `undefined` and the reader
// concludes the record is broken rather than empty.

/** One attachment on a vendor record (§7 `dokumen`). */
export interface VendorDocumentWire {
  nama: string;
  url: string;
}

/** M6A §7 / D19 — the vendor record E-8 and F-4 point at. */
export interface VendorWire {
  id: string;
  nama_vendor: string;
  jenis_layanan: string;
  status: string;
  pic_nama: string;
  pic_kontak: string;
  skema_biaya: string;
  tarif: string | null;
  bagi_hasil_persen: number | null;
  catatan_kinerja: string;
  dokumen: VendorDocumentWire[];
  created_by: string;
  created_at: string;
}

export function vendorToWire(v: vendor.Vendor): VendorWire {
  return {
    id: v.id,
    nama_vendor: v.namaVendor,
    jenis_layanan: v.jenisLayanan,
    status: v.status,
    pic_nama: v.picNama,
    pic_kontak: v.picKontak,
    skema_biaya: v.skemaBiaya,
    tarif: v.tarif,
    bagi_hasil_persen: v.bagiHasilPersen,
    catatan_kinerja: v.catatanKinerja,
    dokumen: v.dokumen.map((d) => ({ nama: d.nama, url: d.url })),
    created_by: v.createdBy,
    created_at: v.createdAt,
  };
}

/**
 * LT-61 follow-up — one row of the admin vendor-account (provisioning)
 * screen. `auth_user_id`/`email`/`status_aktif`/`created_at`/`created_by` are
 * all null together for a vendor that has never been provisioned an account —
 * `status_aktif: null` is deliberately distinct from `false` (no account, vs.
 * an account that exists but is deactivated).
 */
export interface VendorAccountWire {
  vendor_id: string;
  nama_vendor: string;
  auth_user_id: string | null;
  email: string | null;
  status_aktif: boolean | null;
  created_at: string | null;
  created_by: string | null;
}

export function vendorAccountToWire(r: vendor.VendorAccountRow): VendorAccountWire {
  return {
    vendor_id: r.vendorId,
    nama_vendor: r.namaVendor,
    auth_user_id: r.authUserId,
    email: r.email,
    status_aktif: r.statusAktif,
    created_at: r.createdAt,
    created_by: r.createdBy,
  };
}

/**
 * M15-C2 — one row of the admin client-contacts (Client Portal provisioning)
 * screen. Unlike `VendorAccountWire`, every field is non-null: a row here
 * only ever exists for a contact that HAS been provisioned (there is no
 * "unprovisioned Client" placeholder row the way vendor's screen shows every
 * vendor — a Client legitimately has zero-to-many contacts, so "no contact
 * yet" is simply the absence of a row, not a null-filled one).
 */
export interface ClientContactAccountWire {
  auth_user_id: string;
  client_id: string;
  nama_klien: string;
  nama: string;
  email: string | null;
  status_aktif: boolean;
  must_change_password: boolean;
  created_at: string;
  created_by: string;
}

export function clientContactAccountToWire(
  r: clientPortalAuth.ClientContactRow,
): ClientContactAccountWire {
  return {
    auth_user_id: r.authUserId,
    client_id: r.clientId,
    nama_klien: r.namaKlien,
    nama: r.nama,
    email: r.email,
    status_aktif: r.statusAktif,
    must_change_password: r.mustChangePassword,
    created_at: r.createdAt,
    created_by: r.createdBy,
  };
}

// ---------------------------------------------------------------------------
// O57 — Contract (CTR-)
// ---------------------------------------------------------------------------

/** The agreement one client signed, covering n Services (O57). */
export interface ContractWire {
  id: string;
  client_id: string;
  durasi_bulan: number;
  tanggal_mulai: string;
  tanggal_akhir: string;
  catatan: string | null;
  /** R-01: `baru` | `perpanjangan` | `cross_sell`. */
  jenis: string;
  contract_sebelumnya_id: string | null;
  /** Amandemen O57 — kontrak payung (akar) klien; null = kontrak ini payung. */
  payung_contract_id: string | null;
  /** O76 — floor GMV bulanan kontraktual, dikunci Sales saat closing. Read-only. */
  target_gmv_bulanan: string | null;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export function contractToWire(c: contract.Contract): ContractWire {
  return {
    id: c.id,
    client_id: c.clientId,
    durasi_bulan: c.durasiBulan,
    tanggal_mulai: c.tanggalMulai,
    tanggal_akhir: c.tanggalAkhir,
    catatan: c.catatan,
    jenis: c.jenis,
    contract_sebelumnya_id: c.contractSebelumnyaId,
    payung_contract_id: c.payungContractId,
    target_gmv_bulanan: c.targetGmvBulanan,
    created_by: c.createdBy,
    created_at: c.createdAt,
    updated_at: c.updatedAt,
  };
}

/** Inbound: the window an AM declares. */
export function contractFromWire(v: unknown): contract.ContractInput {
  const b = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  return {
    durasiBulan: Number(b.durasi_bulan ?? 0),
    tanggalMulai: String(b.tanggal_mulai ?? ''),
    tanggalAkhir: String(b.tanggal_akhir ?? ''),
    catatan:
      b.catatan === undefined || b.catatan === null ? null : String(b.catatan),
  };
}

/** A-12 — who may approve at the client, and how to escalate past them. */
export interface StrategiDecisionMakerWire {
  nama: string;
  jabatan: string;
  berhak_approve: boolean;
  jalur_eskalasi: string;
}

/** B-3.3 — a top SKU by GMV. */
export interface StrategiTopSkuWire {
  nama: string;
  gmv: string;
  unit_terjual: number;
  harga_jual: string;
  margin_persen: number;
}

/** B-5.4 — a keyword/audience that produced orders. */
export interface StrategiTopKeywordWire {
  keyword: string;
  jumlah_order: number;
}

/** B-5.5 — spend with no orders behind it. */
export interface StrategiKampanyeBoncosWire {
  nama: string;
  spend: string;
}

/** B-6.4 — a top creator by GMV. */
export interface StrategiTopKreatorWire {
  nama: string;
  gmv: string;
}

/** B-8.1 — an active voucher/promo. */
export interface StrategiVoucherWire {
  tipe: string;
  nilai: string;
  syarat: string;
}

/** B-9.1 — a competing store on this channel. */
export interface StrategiKompetitorWire {
  nama: string;
  url: string;
  harga_sebanding: string;
  estimasi_penjualan_bulan: string;
  // M22-K6 (keputusan 2026-11-26 m22-k06-field-tanpa-rumah): opsional, dikirim
  // `null`/`[]` eksplisit bila kosong — kunci yang hilang lebih berbahaya dari null.
  isi_kemasan: string | null;
  satuan: string | null;
  rating: string | null;
  aktivitas: string[];
  tanggal_pengamatan: string | null;
}

/** A-15 + A-16 — one row per (channel, akses); the blocker is a flag on it. */
export interface StrategiAksesWire {
  id: number;
  channel: string;
  akses: string;
  status: string;
  memblokir: boolean;
  target_tanggal_beres: string | null;
  catatan: string;
}

// ---------------------------------------------------------------------------
// Section C (A-07) wire types
// ---------------------------------------------------------------------------

/** C-1/C-2/C-3/C-4 — one row per contracted channel. */
export interface StrategiDiagnosaWire {
  id: number;
  channel: string;
  bottleneck: string;
  /** Rule 6: non-empty free-text reason/evidence for the bottleneck. */
  alasan: string;
  akar_masalah: string | null;
  gap_kompetitor: string | null;
}

/** C-5 — quick wins in the first 14 days. */
export interface StrategiQuickWinWire {
  id: number;
  aksi: string;
  channel: string;
  pic_divisi: string;
  dampak_diharapkan: string;
  urutan: number;
}

/** C-6 — structural risks. */
export interface StrategiRisikoStrukturalWire {
  id: number;
  risiko: string;
  urutan: number;
}

/** C-7 — client prerequisites. */
export interface StrategiPrasyaratKlienWire {
  id: number;
  item: string;
  pic_klien: string;
  deadline: string | null;
  urutan: number;
}

/** The Strategi header (Section J-1 + the contract window) plus Section A. */
export interface StrategiWire {
  id: string;
  /**
   * O57 — the agreement, not a Service. A Strategi covers every Service under
   * the contract, so `service_id` was replaced rather than kept alongside: one
   * id there would name an arbitrary member of the set.
   */
  contract_id: string;
  client_id: string;
  versi_no: number;
  strategi_induk_id: string | null;
  versi_sebelumnya_id: string | null;
  status: string;
  /** Derived from `contracts` — read-only here (house rule #4). */
  durasi_kontrak_bulan: number;
  tanggal_mulai_kontrak: string;
  tanggal_akhir_kontrak: string;
  /** O76 — Contract's locked GMV floor, joined the same way as the window above. */
  target_gmv_kontrak_bulanan: string | null;
  tanggal_mulai_siklus: string | null;
  siklus_terkunci: boolean;
  toleransi_over_persen: number;
  diajukan_pada: string | null;
  disetujui_pada: string | null;
  disetujui_oleh: string | null;
  catatan_reviewer: string | null;
  created_by: string;
  created_at: string;
  // Section A — Konteks Klien & Bisnis (A-05). Nullable because the record is
  // born `Draft` and the form autosaves; presence is a submit-gate concern.
  nama_brand: string | null;
  kategori_utama: string | null;
  sub_kategori: string[];
  model_bisnis: string | null;
  margin_kotor_persen: number | null;
  posisi_harga: string | null;
  usp: string[];
  kapasitas_stok: string | null;
  lead_time_restock_hari: number | null;
  plafon_unit_per_bulan: number | null;
  titik_kirim_kota: string | null;
  titik_kirim_detail: string | null;
  ekspektasi_klien: string | null;
  riwayat_agensi: string | null;
  pantangan_klien: string[];
  pantangan_klien_tidak_ada: boolean;
  decision_maker: StrategiDecisionMakerWire[];
  sla_klien_jam: number | null;
  sla_klien_catatan: string | null;
  aset_dari_klien: string[];
  aset_dari_klien_tidak_ada: boolean;
  aset_catatan: string | null;
  // Section D header (A-08). D-1/D-2/D-4 ride in `targets`, D-8/D-9 in
  // `assumptions`, and D-3 is derived (`komposisi_kontribusi`) — these four are
  // what is neither a matrix nor a list.
  definisi_berhasil_30: string | null;
  definisi_berhasil_60: string | null;
  definisi_berhasil_90: string | null;
  leading_indicator: string[];
  /**
   * D-7 — §4.1 HARD-INTERNAL. Present here because this body serves the INTERNAL
   * app only; the client-facing `/s/{token}` renderer (A-11) is a separate
   * serialiser that applies the visibility filter BEFORE serialising, so it must
   * never reuse this shape.
   */
  sanggahan_alasan: string | null;
  /** Money ⇒ string, integer minor units (frozen invariant), like `nilai_floor`. */
  sanggahan_angka_pembanding: string | null;
  sanggahan_target_realistis: string | null;
  sanggahan_diajukan_pada: string | null;
  sanggahan_diajukan_oleh: string | null;
  // Section E/H narrative header fields (A-09a). The rest of E/H are child rows:
  // E-3…E-11 in `pillars`, H-1 in `risks`.
  growth_thesis: string | null;
  urutan_eksekusi_alasan: string | null;
  skenario_mundur: string | null;
  /** H-4 — §4.1 HARD-INTERNAL, same caveat as `sanggahan_*` above. */
  kondisi_stop_scope: string | null;
  // Section G/I header fields (A-09b). G-1/G-2 are child rows below.
  review_klien_frekuensi: string | null;
  review_klien_format: string | null;
  review_klien_pic: string | null;
  review_internal_frekuensi: string | null;
  metrik_laporan_klien: string[];
}

export function strategiToWire(s: strategi.Strategi): StrategiWire {
  return {
    id: s.id,
    contract_id: s.contractId,
    client_id: s.clientId,
    versi_no: s.versiNo,
    strategi_induk_id: s.strategiIndukId,
    versi_sebelumnya_id: s.versiSebelumnyaId,
    status: s.status,
    durasi_kontrak_bulan: s.durasiKontrakBulan,
    tanggal_mulai_kontrak: s.tanggalMulaiKontrak,
    tanggal_akhir_kontrak: s.tanggalAkhirKontrak,
    target_gmv_kontrak_bulanan: s.targetGmvKontrakBulanan,
    tanggal_mulai_siklus: s.tanggalMulaiSiklus,
    siklus_terkunci: s.siklusTerkunci,
    toleransi_over_persen: s.toleransiOverPersen,
    diajukan_pada: s.diajukanPada,
    disetujui_pada: s.disetujuiPada,
    disetujui_oleh: s.disetujuiOleh,
    catatan_reviewer: s.catatanReviewer,
    created_by: s.createdBy,
    created_at: s.createdAt,
    nama_brand: s.namaBrand,
    kategori_utama: s.kategoriUtama,
    sub_kategori: s.subKategori,
    model_bisnis: s.modelBisnis,
    margin_kotor_persen: s.marginKotorPersen,
    posisi_harga: s.posisiHarga,
    usp: s.usp,
    kapasitas_stok: s.kapasitasStok,
    lead_time_restock_hari: s.leadTimeRestockHari,
    plafon_unit_per_bulan: s.plafonUnitPerBulan,
    titik_kirim_kota: s.titikKirimKota,
    titik_kirim_detail: s.titikKirimDetail,
    ekspektasi_klien: s.ekspektasiKlien,
    riwayat_agensi: s.riwayatAgensi,
    pantangan_klien: s.pantanganKlien,
    pantangan_klien_tidak_ada: s.pantanganKlienTidakAda,
    decision_maker: s.decisionMaker.map((d) => ({
      nama: d.nama,
      jabatan: d.jabatan,
      berhak_approve: d.berhakApprove,
      jalur_eskalasi: d.jalurEskalasi,
    })),
    sla_klien_jam: s.slaKlienJam,
    sla_klien_catatan: s.slaKlienCatatan,
    aset_dari_klien: s.asetDariKlien,
    aset_dari_klien_tidak_ada: s.asetDariKlienTidakAda,
    aset_catatan: s.asetCatatan,
    definisi_berhasil_30: s.definisiBerhasil30,
    definisi_berhasil_60: s.definisiBerhasil60,
    definisi_berhasil_90: s.definisiBerhasil90,
    leading_indicator: s.leadingIndicator,
    sanggahan_alasan: s.sanggahanAlasan,
    sanggahan_angka_pembanding: s.sanggahanAngkaPembanding,
    sanggahan_target_realistis: s.sanggahanTargetRealistis,
    sanggahan_diajukan_pada: s.sanggahanDiajukanPada,
    sanggahan_diajukan_oleh: s.sanggahanDiajukanOleh,
    growth_thesis: s.growthThesis,
    urutan_eksekusi_alasan: s.urutanEksekusiAlasan,
    skenario_mundur: s.skenarioMundur,
    kondisi_stop_scope: s.kondisiStopScope,
    review_klien_frekuensi: s.reviewKlienFrekuensi,
    review_klien_format: s.reviewKlienFormat,
    review_klien_pic: s.reviewKlienPic,
    review_internal_frekuensi: s.reviewInternalFrekuensi,
    metrik_laporan_klien: s.metrikLaporanKlien,
  };
}

/**
 * One row of `GET /strategi` — the SPV/Head of Account queue (owner QA
 * 2026-08-26). `owner_am`/`owner_am_nama` added for S-03 (`/persetujuan`
 * "Persetujuan Strategi" card) — same shape `PendingHoldRequestWire` /
 * `PendingClosureRequestWire` already use.
 */
export interface StrategiQueueRowWire {
  id: string;
  contract_id: string;
  client_id: string;
  client_toko: string;
  versi_no: number;
  status: string;
  growth_thesis: string | null;
  tanggal_mulai_kontrak: string;
  tanggal_akhir_kontrak: string;
  diajukan_pada: string | null;
  owner_am: string | null;
  owner_am_nama: string;
}

export function strategiQueueRowToWire(r: strategi.StrategiQueueRow): StrategiQueueRowWire {
  return {
    id: r.id,
    contract_id: r.contractId,
    client_id: r.clientId,
    client_toko: r.clientToko,
    versi_no: r.versiNo,
    status: r.status,
    growth_thesis: r.growthThesis,
    tanggal_mulai_kontrak: r.tanggalMulaiKontrak,
    tanggal_akhir_kontrak: r.tanggalAkhirKontrak,
    diajukan_pada: r.diajukanPada,
    owner_am: r.ownerAm,
    owner_am_nama: r.ownerAmNama,
  };
}

/** B-1 / B-5 — one row per month of the declared window (D11). */
export interface StrategiBaselineMonthWire {
  month_index: number;
  gmv: string;
  jumlah_pesanan: number;
  persen_batal: number;
  ad_spend: string;
  roas: number;
  acos: number;
  aov: string | null;
}

/** Section B-0 block, with its baseline months nested. */
export interface StrategiChannelWire {
  id: number;
  channel: string;
  channel_lain: string | null;
  status_channel: string;
  nama_toko: string;
  url_toko: string;
  umur_toko_bulan: number | null;
  badge: string | null;
  target_tanggal_live: string | null;
  prasyarat_pembukaan: string[];
  sumber_data: string | null;
  tanggal_ambil_data: string | null;
  lampiran: string | null;
  periode_baseline_bulan: number | null;
  periode_mulai: string | null;
  periode_akhir: string | null;
  /** G3-REFERENCE-PERIODE opsi (B) — periode PDT (awal bulan) yang AM deklarasikan sebagai acuan Section B3. */
  periode_referensi_pdt: string | null;
  alasan_periode_pendek: string | null;
  /** E-2 (A-09b) — Section E, stored per channel because that is its grain. */
  prioritas: string | null;
  prioritas_alasan: string | null;
  catatan_periode_pendek: string | null;
  // Section B groups B-2 … B-9 (A-06). One figure per channel; the monthly ones
  // (B-1, B-5.1/5.2) are rows in `baseline`.
  pengunjung_per_bulan: number | null;
  conversion_rate_persen: number | null;
  trafik_organik_persen: number | null;
  trafik_iklan_persen: number | null;
  trafik_affiliate_persen: number | null;
  trafik_live_persen: number | null;
  trafik_video_persen: number | null;
  trafik_luar_persen: number | null;
  entry_point_utama: string | null;
  entry_point_catatan: string | null;
  sku_listed: number | null;
  sku_aktif: number | null;
  sku_pareto_80: number | null;
  top_sku: StrategiTopSkuWire[];
  sku_slow_moving: number | null;
  sku_stok_kritis: string[];
  listing_layak_persen: number | null;
  rating_toko: number | null;
  jumlah_ulasan: number | null;
  chat_response_rate_persen: number | null;
  chat_response_menit: number | null;
  pesanan_terlambat_persen: number | null;
  poin_penalti: number | null;
  catatan_penalti: string | null;
  tema_keluhan: string[];
  tipe_kampanye: string[];
  tipe_kampanye_tidak_ada: boolean;
  jumlah_kampanye_aktif: number | null;
  top_keyword: StrategiTopKeywordWire[];
  kampanye_boncos: StrategiKampanyeBoncosWire[];
  affiliate_aktif_30hari: number | null;
  gmv_affiliate: string | null;
  gmv_affiliate_persen: number | null;
  komisi_open_persen: number | null;
  komisi_target_persen: number | null;
  top_kreator: StrategiTopKreatorWire[];
  program_sampel: string | null;
  program_sampel_catatan: string | null;
  jumlah_video_per_bulan: number | null;
  total_views: number | null;
  gmv_video: string | null;
  jam_live_per_bulan: number | null;
  gmv_live: string | null;
  // B-7.2 third figure — computed, `null` at zero live hours (renders `—`).
  gmv_per_jam_live: string | null;
  host_live: string | null;
  studio_live: string | null;
  studio_catatan: string | null;
  voucher_aktif: StrategiVoucherWire[];
  voucher_aktif_tidak_ada: boolean;
  program_platform: string[];
  program_platform_tidak_ada: boolean;
  beban_promo_persen: number | null;
  kompetitor: StrategiKompetitorWire[];
  kompetitor_lebih_baik: string[];
  kompetitor_catatan: string | null;
  celah_kompetitor: string | null;
  // B-1.5 — derived from `baseline`, never stored.
  tren: string | null;
  tren_persen: number | null;
  baseline: StrategiBaselineMonthWire[];
}

export interface StrategiTargetWire {
  channel: string;
  month_index: number;
  metric: string;
  nilai_floor: string | null;
  nilai_stretch: string;
  sumber_floor: string | null;
}

/**
 * D-3 — komposisi kontribusi channel. TURUNAN (X-11), tidak pernah disimpan.
 * `persen` null saat total GMV nol — klien merender `—` (aturan rumah #7).
 */
export interface StrategiKomposisiWire {
  channel: string;
  target_gmv: string;
  persen: number | null;
}

export interface StrategiAssumptionWire {
  kode: string;
  asumsi: string;
  pemilik: string;
  cara_verifikasi: string;
  status: string;
  target_terkait: string[];
}

export interface StrategiPillarWire {
  id: number;
  jenis: string;
  channel: string | null;
  urutan: number;
  sku: string | null;
  peran: string | null;
  aksi: string;
  target: string;
  harga_normal: string | null;
  harga_promo: string | null;
  floor_price: string | null;
  vendor_id: string | null;
  slot_jam: number | null;
  tarif: string | null;
  target_gmv_per_jam: string | null;
  detail: Record<string, unknown>;
}

export interface StrategiResourceWire {
  id: number;
  jenis: string;
  channel: string | null;
  divisi: string | null;
  nilai: string | null;
  jumlah: number | null;
  satuan: string | null;
  jumlah_satuan_kategori: string | null;
  sumber_dana: string | null;
  vendor_id: string | null;
  skema_biaya: string | null;
  catatan: string;
}

export interface StrategiRiskWire {
  id: number;
  risiko: string;
  dampak: string;
  kemungkinan: string;
  mitigasi: string;
  pic: string;
  urutan: number;
}

/** E-12 — client dependency during execution (A-09b). */
export interface StrategiKetergantunganWire {
  id: number;
  item: string;
  kapan: string;
  konsekuensi: string;
  urutan: number;
}

/** G-1 — work phase (A-09b). */
export interface StrategiFaseWire {
  id: number;
  nama: string;
  tanggal_mulai: string;
  tanggal_akhir: string;
  tujuan: string;
  kriteria_lulus: string;
  urutan: number;
}

/** G-2 — big date inside the contract window (A-09b). */
export interface StrategiTanggalBesarWire {
  id: number;
  tanggal: string;
  nama: string;
  peran: string;
  urutan: number;
}

/**
 * H-2 — a declared revision trigger (A-09b).
 * `ambang` is a COUNT (percent or days), not money, so it stays a number — the
 * string rule on this boundary is specifically about rupiah.
 */
export interface StrategiTriggerRevisiWire {
  id: number;
  kode: string;
  ambang: number | null;
  catatan: string | null;
  urutan: number;
}

/** I-2 + I-4 — Brief-receiving division, dispatch position, division note. */
export interface StrategiDispatchWire {
  id: number;
  divisi: string;
  urutan: number;
  catatan: string | null;
}

/**
 * A-10 / Rule 16 — one field's visibility, with everything the form needs to
 * draw the switch.
 *
 * `tier` and `dapat_diubah` are DERIVED and shipped anyway: without them the FE
 * would have to carry its own copy of the §4.1 map to know which switches to
 * render as locked, and a third copy of that map is exactly the leak
 * `packages/core/src/visibility.ts` was centralised to prevent.
 */
export interface StrategiFieldVisibilityWire {
  field_id: string;
  visibilitas: string;
  tier: string;
  dapat_diubah: boolean;
  diubah_oleh: string | null;
  diubah_pada: string | null;
}

export function strategiFieldVisibilityToWire(
  v: strategi.StrategiFieldVisibility,
): StrategiFieldVisibilityWire {
  return {
    field_id: v.fieldId,
    visibilitas: v.visibilitas,
    tier: v.tier,
    dapat_diubah: v.dapatDiubah,
    diubah_oleh: v.diubahOleh,
    diubah_pada: v.diubahPada,
  };
}

/** A-11 — the share link's status, secret never included. */
export interface ShareLinkStatusWire {
  status: 'none' | 'aktif' | 'dicabut';
  tanggal_kedaluwarsa: string | null;
  created_at: string | null;
  created_by: string | null;
  dicabut_pada: string | null;
}

export function shareLinkStatusToWire(s: strategi.ShareLinkStatus): ShareLinkStatusWire {
  return {
    status: s.status,
    tanggal_kedaluwarsa: s.tanggalKedaluwarsa,
    created_at: s.createdAt,
    created_by: s.createdBy,
    dicabut_pada: s.dicabutPada,
  };
}

/** A-11 — the create response, carrying the plaintext token exactly once. */
export interface ShareTokenCreatedWire extends ShareLinkStatusWire {
  token: string;
}

export function shareTokenCreatedToWire(s: strategi.ShareTokenCreated): ShareTokenCreatedWire {
  return { ...shareLinkStatusToWire(s), token: s.token };
}

export interface StrategiEventWire {
  versi_no: number;
  peristiwa: string;
  aktor: string;
  catatan: string | null;
  trigger_revisi: string[];
  alasan_revisi: string | null;
  asumsi_gugur: string[];
  created_at: string;
}

/**
 * J-4 — one changed field in the auto-diff. Flat (not a discriminated union) so
 * the response-shape guard checks it as one interface: `jenis` says which half
 * is meaningful — scalar rows carry `sebelum`/`sesudah` (collections leave them
 * null), collection rows carry `ditambah`/`dihapus`/`diubah` (scalars leave them
 * empty/0). Every key is always present (never `omitempty`): a missing key is the
 * O43 blank-page defect, so the inactive half is sent explicitly.
 */
export interface StrategiDiffEntryWire {
  jenis: 'skalar' | 'koleksi';
  field_id: string;
  seksi: string;
  label: string;
  sebelum: string | null;
  sesudah: string | null;
  ditambah: string[];
  dihapus: string[];
  diubah: number;
}

export interface StrategiDiffWire {
  versi_no: number;
  versi_sebelumnya_id: string | null;
  versi_sebelumnya_no: number | null;
  ada_perbandingan: boolean;
  entri: StrategiDiffEntryWire[];
}

export function strategiDiffToWire(d: strategi.StrategiDiff): StrategiDiffWire {
  return {
    versi_no: d.versiNo,
    versi_sebelumnya_id: d.versiSebelumnyaId,
    versi_sebelumnya_no: d.versiSebelumnyaNo,
    ada_perbandingan: d.adaPerbandingan,
    entri: d.entri.map((e) => ({
      jenis: e.jenis,
      field_id: e.fieldId,
      seksi: e.seksi,
      label: e.label,
      sebelum: e.jenis === 'skalar' ? e.sebelum : null,
      sesudah: e.jenis === 'skalar' ? e.sesudah : null,
      ditambah: e.jenis === 'koleksi' ? e.ditambah : [],
      dihapus: e.jenis === 'koleksi' ? e.dihapus : [],
      diubah: e.jenis === 'koleksi' ? e.diubah : 0,
    })),
  };
}

/** The whole record as the Section A→J form loads it. */
export interface StrategiDetailWire extends StrategiWire {
  channels: StrategiChannelWire[];
  akses: StrategiAksesWire[];
  /** A-07 Section C: per-channel diagnosis. */
  diagnosa: StrategiDiagnosaWire[];
  quick_wins: StrategiQuickWinWire[];
  risiko_struktural: StrategiRisikoStrukturalWire[];
  prasyarat_klien: StrategiPrasyaratKlienWire[];
  targets: StrategiTargetWire[];
  komposisi_kontribusi: StrategiKomposisiWire[];
  assumptions: StrategiAssumptionWire[];
  pillars: StrategiPillarWire[];
  resources: StrategiResourceWire[];
  risks: StrategiRiskWire[];
  // A-09b — Section E-12 / G-1 / G-2 / H-2 / I-2+I-4.
  ketergantungan: StrategiKetergantunganWire[];
  fase: StrategiFaseWire[];
  tanggal_besar: StrategiTanggalBesarWire[];
  trigger_revisi: StrategiTriggerRevisiWire[];
  dispatch: StrategiDispatchWire[];
  /** A-10 — the §4.1 visibility overlay, one entry per field ID. */
  visibilitas: StrategiFieldVisibilityWire[];
  riwayat: StrategiEventWire[];
}

/** B-9.1 — satu kompetitor. Kunci opsional M22-K6 dikirim `null`/`[]` eksplisit. */
export function strategiKompetitorToWire(k: strategi.StrategiKompetitor): StrategiKompetitorWire {
  return {
    nama: k.nama,
    url: k.url,
    harga_sebanding: k.hargaSebanding,
    estimasi_penjualan_bulan: k.estimasiPenjualanBulan,
    isi_kemasan: k.isiKemasan ?? null,
    satuan: k.satuan ?? null,
    rating: k.rating ?? null,
    aktivitas: k.aktivitas ?? [],
    tanggal_pengamatan: k.tanggalPengamatan ?? null,
  };
}

export function strategiDetailToWire(d: strategi.StrategiDetail): StrategiDetailWire {
  return {
    ...strategiToWire(d),
    channels: d.channels.map((c) => ({
      id: c.id,
      channel: c.channel,
      channel_lain: c.channelLain,
      status_channel: c.statusChannel,
      nama_toko: c.namaToko,
      url_toko: c.urlToko,
      umur_toko_bulan: c.umurTokoBulan,
      badge: c.badge,
      target_tanggal_live: c.targetTanggalLive,
      prasyarat_pembukaan: c.prasyaratPembukaan,
      sumber_data: c.sumberData,
      tanggal_ambil_data: c.tanggalAmbilData,
      lampiran: c.lampiran,
      periode_baseline_bulan: c.periodeBaselineBulan,
      periode_mulai: c.periodeMulai,
      periode_akhir: c.periodeAkhir,
      periode_referensi_pdt: c.periodeReferensiPdt,
      alasan_periode_pendek: c.alasanPeriodePendek,
      prioritas: c.prioritas,
      prioritas_alasan: c.prioritasAlasan,
      catatan_periode_pendek: c.catatanPeriodePendek,
      pengunjung_per_bulan: c.pengunjungPerBulan,
      conversion_rate_persen: c.conversionRatePersen,
      trafik_organik_persen: c.trafikOrganikPersen,
      trafik_iklan_persen: c.trafikIklanPersen,
      trafik_affiliate_persen: c.trafikAffiliatePersen,
      trafik_live_persen: c.trafikLivePersen,
      trafik_video_persen: c.trafikVideoPersen,
      trafik_luar_persen: c.trafikLuarPersen,
      entry_point_utama: c.entryPointUtama,
      entry_point_catatan: c.entryPointCatatan,
      sku_listed: c.skuListed,
      sku_aktif: c.skuAktif,
      sku_pareto_80: c.skuPareto80,
      top_sku: c.topSku.map((s) => ({
        nama: s.nama,
        gmv: s.gmv,
        unit_terjual: s.unitTerjual,
        harga_jual: s.hargaJual,
        margin_persen: s.marginPersen,
      })),
      sku_slow_moving: c.skuSlowMoving,
      sku_stok_kritis: c.skuStokKritis,
      listing_layak_persen: c.listingLayakPersen,
      rating_toko: c.ratingToko,
      jumlah_ulasan: c.jumlahUlasan,
      chat_response_rate_persen: c.chatResponseRatePersen,
      chat_response_menit: c.chatResponseMenit,
      pesanan_terlambat_persen: c.pesananTerlambatPersen,
      poin_penalti: c.poinPenalti,
      catatan_penalti: c.catatanPenalti,
      tema_keluhan: c.temaKeluhan,
      tipe_kampanye: c.tipeKampanye,
      tipe_kampanye_tidak_ada: c.tipeKampanyeTidakAda,
      jumlah_kampanye_aktif: c.jumlahKampanyeAktif,
      top_keyword: c.topKeyword.map((k) => ({
        keyword: k.keyword,
        jumlah_order: k.jumlahOrder,
      })),
      kampanye_boncos: c.kampanyeBoncos.map((k) => ({ nama: k.nama, spend: k.spend })),
      affiliate_aktif_30hari: c.affiliateAktif30Hari,
      gmv_affiliate: c.gmvAffiliate,
      gmv_affiliate_persen: c.gmvAffiliatePersen,
      komisi_open_persen: c.komisiOpenPersen,
      komisi_target_persen: c.komisiTargetPersen,
      top_kreator: c.topKreator.map((k) => ({ nama: k.nama, gmv: k.gmv })),
      program_sampel: c.programSampel,
      program_sampel_catatan: c.programSampelCatatan,
      jumlah_video_per_bulan: c.jumlahVideoPerBulan,
      total_views: c.totalViews,
      gmv_video: c.gmvVideo,
      jam_live_per_bulan: c.jamLivePerBulan,
      gmv_live: c.gmvLive,
      gmv_per_jam_live: c.gmvPerJamLive,
      host_live: c.hostLive,
      studio_live: c.studioLive,
      studio_catatan: c.studioCatatan,
      voucher_aktif: c.voucherAktif.map((v) => ({
        tipe: v.tipe,
        nilai: v.nilai,
        syarat: v.syarat,
      })),
      voucher_aktif_tidak_ada: c.voucherAktifTidakAda,
      program_platform: c.programPlatform,
      program_platform_tidak_ada: c.programPlatformTidakAda,
      beban_promo_persen: c.bebanPromoPersen,
      kompetitor: c.kompetitor.map(strategiKompetitorToWire),
      kompetitor_lebih_baik: c.kompetitorLebihBaik,
      kompetitor_catatan: c.kompetitorCatatan,
      celah_kompetitor: c.celahKompetitor,
      tren: c.tren,
      tren_persen: c.trenPersen,
      baseline: c.baseline.map((b) => ({
        month_index: b.monthIndex,
        gmv: b.gmv,
        jumlah_pesanan: b.jumlahPesanan,
        persen_batal: b.persenBatal,
        ad_spend: b.adSpend,
        roas: b.roas,
        acos: b.acos,
        aov: b.aov,
      })),
    })),
    akses: d.akses.map((a) => ({
      id: a.id,
      channel: a.channel,
      akses: a.akses,
      status: a.status,
      memblokir: a.memblokir,
      target_tanggal_beres: a.targetTanggalBeres,
      catatan: a.catatan,
    })),
    diagnosa: d.diagnosa.map((diag) => ({
      id: diag.id,
      channel: diag.channel,
      bottleneck: diag.bottleneck,
      alasan: diag.alasan,
      akar_masalah: diag.akarMasalah,
      gap_kompetitor: diag.gapKompetitor,
    })),
    quick_wins: d.quickWins.map((q) => ({
      id: q.id,
      aksi: q.aksi,
      channel: q.channel,
      pic_divisi: q.picDivisi,
      dampak_diharapkan: q.dampakDiharapkan,
      urutan: q.urutan,
    })),
    risiko_struktural: d.risikoStruktural.map((r) => ({
      id: r.id,
      risiko: r.risiko,
      urutan: r.urutan,
    })),
    prasyarat_klien: d.prasyaratKlien.map((p) => ({
      id: p.id,
      item: p.item,
      pic_klien: p.picKlien,
      deadline: p.deadline,
      urutan: p.urutan,
    })),
    targets: d.targets.map((t) => ({
      channel: t.channel,
      month_index: t.monthIndex,
      metric: t.metric,
      nilai_floor: t.nilaiFloor,
      nilai_stretch: t.nilaiStretch,
      sumber_floor: t.sumberFloor,
    })),
    komposisi_kontribusi: d.komposisiKontribusi.map((k) => ({
      channel: k.channel,
      target_gmv: k.targetGmv,
      // Sent explicitly as `null`, never omitted: a MISSING key blanks the cell
      // in a way the page cannot distinguish from "no data loaded" (O43).
      persen: k.persen,
    })),
    assumptions: d.assumptions.map((a) => ({
      kode: a.kode,
      asumsi: a.asumsi,
      pemilik: a.pemilik,
      cara_verifikasi: a.caraVerifikasi,
      status: a.status,
      target_terkait: a.targetTerkait,
    })),
    pillars: d.pillars.map((p) => ({
      id: p.id,
      jenis: p.jenis,
      channel: p.channel,
      urutan: p.urutan,
      sku: p.sku,
      peran: p.peran,
      aksi: p.aksi,
      target: p.target,
      harga_normal: p.hargaNormal,
      harga_promo: p.hargaPromo,
      floor_price: p.floorPrice,
      vendor_id: p.vendorId,
      slot_jam: p.slotJam,
      tarif: p.tarif,
      target_gmv_per_jam: p.targetGmvPerJam,
      detail: p.detail,
    })),
    resources: d.resources.map((r) => ({
      id: r.id,
      jenis: r.jenis,
      channel: r.channel,
      divisi: r.divisi,
      nilai: r.nilai,
      jumlah: r.jumlah,
      satuan: r.satuan,
      jumlah_satuan_kategori: r.jumlahSatuanKategori,
      sumber_dana: r.sumberDana,
      vendor_id: r.vendorId,
      skema_biaya: r.skemaBiaya,
      catatan: r.catatan,
    })),
    risks: d.risks.map((r) => ({
      id: r.id,
      risiko: r.risiko,
      dampak: r.dampak,
      kemungkinan: r.kemungkinan,
      mitigasi: r.mitigasi,
      pic: r.pic,
      urutan: r.urutan,
    })),
    ketergantungan: d.ketergantungan.map((k) => ({
      id: k.id,
      item: k.item,
      kapan: k.kapan,
      konsekuensi: k.konsekuensi,
      urutan: k.urutan,
    })),
    fase: d.fase.map((f) => ({
      id: f.id,
      nama: f.nama,
      tanggal_mulai: f.tanggalMulai,
      tanggal_akhir: f.tanggalAkhir,
      tujuan: f.tujuan,
      kriteria_lulus: f.kriteriaLulus,
      urutan: f.urutan,
    })),
    tanggal_besar: d.tanggalBesar.map((t) => ({
      id: t.id,
      tanggal: t.tanggal,
      nama: t.nama,
      peran: t.peran,
      urutan: t.urutan,
    })),
    trigger_revisi: d.triggerRevisi.map((t) => ({
      id: t.id,
      kode: t.kode,
      ambang: t.ambang,
      catatan: t.catatan,
      urutan: t.urutan,
    })),
    dispatch: d.dispatch.map((x) => ({
      id: x.id,
      divisi: x.divisi,
      urutan: x.urutan,
      catatan: x.catatan,
    })),
    visibilitas: d.visibilitas.map(strategiFieldVisibilityToWire),
    riwayat: d.riwayat.map((e) => ({
      versi_no: e.versiNo,
      peristiwa: e.peristiwa,
      aktor: e.aktor,
      catatan: e.catatan,
      trigger_revisi: e.triggerRevisi,
      alasan_revisi: e.alasanRevisi,
      asumsi_gugur: e.asumsiGugur,
      created_at: e.createdAt,
    })),
  };
}

/** §5 step 5 — the live "still missing" list, not a first-error message. */
export interface StrategiKekuranganWire {
  kode: string;
  pesan: string;
}

export function strategiKekuranganToWire(k: strategi.Kekurangan): StrategiKekuranganWire {
  return { kode: k.kode, pesan: k.pesan };
}

// --- Interview → Strategi prefill (RAB-09) ---------------------------------

export interface StrategiPrefillItemWire {
  interview_field: string;
  strategi_field: string;
  nilai: string;
  catatan: string | null;
}

export interface StrategiPrefillWire {
  interview_id: string;
  verdict: string;
  unlocked: boolean;
  flags: string[];
  copy_prasyarat_ke_c7: boolean;
  wajib_catatan_mitigasi: boolean;
  items: StrategiPrefillItemWire[];
}

export function strategiPrefillToWire(p: strategi.StrategiPrefill): StrategiPrefillWire {
  return {
    interview_id: p.interviewId,
    verdict: p.verdict,
    unlocked: p.unlocked,
    flags: [...p.flags],
    copy_prasyarat_ke_c7: p.copyPrasyaratKeC7,
    wajib_catatan_mitigasi: p.wajibCatatanMitigasi,
    items: p.items.map((i) => ({
      interview_field: i.interviewField,
      strategi_field: i.strategiField,
      nilai: i.nilai,
      // Explicit null, never omitted (O43): a missing key blanks the page.
      catatan: i.catatan ?? null,
    })),
  };
}

// --- Riset awal baseline → Section B channel prefill (RAB-11 / RAB-12) ------

export interface StrategiBaselineMonthSuggestionWire {
  month_index: number;
  label: string | null;
  gmv: string | null;
  jumlah_pesanan: number | null;
  /** B1-IKLAN-PER-BULAN — `null` eksplisit, tidak pernah dihilangkan (kelas O43). */
  ad_spend: string | null;
  roas: number | null;
  acos: number | null;
  /** B1-BATAL-TIKTOK — idem: `null` eksplisit, tidak pernah dihilangkan. */
  persen_batal: number | null;
}

/** RAB-12 — attribution WITHIN the TikTok Shop platform, never a channel of its own. */
export interface StrategiGmvMixRincianWire {
  video_afiliasi: number | null;
  live_afiliasi: number | null;
  video_toko: number | null;
  live_toko: number | null;
  kartu_produk_dan_lain: number | null;
}

/** B-3.3 — one top-SKU row. `unit_terjual` terisi dari `pdt_fact_sku_period.
 *  produk_terjual` (jalur PDT), `null` di jalur payload Riset Awal dan untuk
 *  TikTok basis `net`. `harga_jual`/`margin_persen` TIDAK ada di sini — lihat
 *  docblock `TopSkuSuggestion` (`@cdps/domain`) untuk kenapa. */
export interface StrategiTopSkuSuggestionWire {
  nama: string;
  gmv: string | null;
  unit_terjual: number | null;
  klik: number | null;
  ctor_persen: number | null;
}

/** B-6.4 — one top-creator row the baseline payload carries. */
export interface StrategiTopKreatorSuggestionWire {
  nama: string;
  gmv: string | null;
}

export interface StrategiChannelBaselineSuggestionWire {
  client_platform_id: number;
  platform: string;
  channel: string;
  channel_lain: string | null;
  metode_baseline: string;
  kondisi_toko: string;
  skor: number | null;
  periode_baseline_bulan: number | null;
  cakupan_riwayat: string | null;
  alasan_periode_pendek_wajib: boolean;
  sumber_data: string | null;
  tanggal_ambil_data: string | null;
  lampiran: string | null;
  roas: number | null;
  ad_spend: string | null;
  aov: string | null;
  baseline_bulan: StrategiBaselineMonthSuggestionWire[];
  gmv_mix: StrategiGmvMixRincianWire | null;
  // B3 — §4.4. `null` = the payload has no source for it ⇒ still manual, still
  // gates submit. Emitted as an EXPLICIT null, never omitted (O43).
  payload_schema: string | null;
  payload_terbaca: boolean;
  periode_referensi: string | null;
  /** G3-REFERENCE-PERIODE opsi (B) — periode PDT saran (deklarasi AM bila
   *  ada, else batch verified terbaru) dan daftar periode verified tersedia. */
  periode_referensi_pdt_saran: string | null;
  periode_referensi_pdt_opsi: string[];
  refund_rate_persen: number | null;
  chat_response_rate_persen: number | null;
  chat_response_menit: number | null;
  poin_penalti: number | null;
  pengunjung_per_bulan: number | null;
  conversion_rate_persen: number | null;
  trafik_organik_persen: number | null;
  trafik_iklan_persen: number | null;
  trafik_affiliate_persen: number | null;
  trafik_live_persen: number | null;
  trafik_video_persen: number | null;
  trafik_luar_persen: number | null;
  sku_listed: number | null;
  sku_aktif: number | null;
  sku_pareto_80: number | null;
  sku_slow_moving: number | null;
  top_sku: StrategiTopSkuSuggestionWire[];
  jumlah_kampanye_aktif: number | null;
  tipe_kampanye: string[];
  affiliate_aktif_30hari: number | null;
  gmv_affiliate: string | null;
  gmv_affiliate_persen: number | null;
  top_kreator: StrategiTopKreatorSuggestionWire[];
  sampel_terkirim: number | null;
  jumlah_video_per_bulan: number | null;
  total_views: number | null;
  gmv_video: string | null;
  jam_live_per_bulan: number | null;
  gmv_live: string | null;
}

export interface StrategiBaselinePrefillWire {
  interview_id: string;
  /** LSEB-53 */
  toko_baru: boolean;
  channels: StrategiChannelBaselineSuggestionWire[];
}

export function strategiBaselinePrefillToWire(
  p: strategi.StrategiBaselinePrefill,
): StrategiBaselinePrefillWire {
  return {
    interview_id: p.interviewId,
    toko_baru: p.tokoBaru === true,
    channels: p.channels.map((c) => ({
      client_platform_id: c.clientPlatformId,
      platform: c.platform,
      channel: c.channel,
      // Explicit null everywhere, never omitted (O43): a missing key blanks the page.
      channel_lain: c.channelLain ?? null,
      metode_baseline: c.metodeBaseline,
      kondisi_toko: c.kondisiToko,
      skor: c.skor ?? null,
      periode_baseline_bulan: c.periodeBaselineBulan ?? null,
      cakupan_riwayat: c.cakupanRiwayat ?? null,
      alasan_periode_pendek_wajib: c.alasanPeriodePendekWajib,
      sumber_data: c.sumberData ?? null,
      tanggal_ambil_data: c.tanggalAmbilData ?? null,
      lampiran: c.lampiran ?? null,
      roas: c.roas ?? null,
      ad_spend: c.adSpend ?? null,
      aov: c.aov ?? null,
      baseline_bulan: c.baselineBulan.map((m) => ({
        month_index: m.monthIndex,
        label: m.label ?? null,
        gmv: m.gmv ?? null,
        jumlah_pesanan: m.jumlahPesanan ?? null,
        ad_spend: m.adSpend ?? null,
        roas: m.roas ?? null,
        acos: m.acos ?? null,
        persen_batal: m.persenBatal ?? null,
      })),
      gmv_mix:
        c.gmvMix === null
          ? null
          : {
              video_afiliasi: c.gmvMix.videoAfiliasi ?? null,
              live_afiliasi: c.gmvMix.liveAfiliasi ?? null,
              video_toko: c.gmvMix.videoToko ?? null,
              live_toko: c.gmvMix.liveToko ?? null,
              kartu_produk_dan_lain: c.gmvMix.kartuProdukDanLain ?? null,
            },
      payload_schema: c.payloadSchema ?? null,
      payload_terbaca: c.payloadTerbaca,
      periode_referensi: c.periodeReferensi ?? null,
      periode_referensi_pdt_saran: c.periodeReferensiPdtSaran ?? null,
      periode_referensi_pdt_opsi: [...c.periodeReferensiPdtOpsi],
      refund_rate_persen: c.refundRatePersen ?? null,
      chat_response_rate_persen: c.chatResponseRatePersen ?? null,
      chat_response_menit: c.chatResponseMenit ?? null,
      poin_penalti: c.poinPenalti ?? null,
      pengunjung_per_bulan: c.pengunjungPerBulan ?? null,
      conversion_rate_persen: c.conversionRatePersen ?? null,
      trafik_organik_persen: c.trafikOrganikPersen ?? null,
      trafik_iklan_persen: c.trafikIklanPersen ?? null,
      trafik_affiliate_persen: c.trafikAffiliatePersen ?? null,
      trafik_live_persen: c.trafikLivePersen ?? null,
      trafik_video_persen: c.trafikVideoPersen ?? null,
      trafik_luar_persen: c.trafikLuarPersen ?? null,
      sku_listed: c.skuListed ?? null,
      sku_aktif: c.skuAktif ?? null,
      sku_pareto_80: c.skuPareto80 ?? null,
      sku_slow_moving: c.skuSlowMoving ?? null,
      top_sku: c.topSku.map((t) => ({
        nama: t.nama,
        gmv: t.gmv ?? null,
        unit_terjual: t.unitTerjual ?? null,
        klik: t.klik ?? null,
        ctor_persen: t.ctorPersen ?? null,
      })),
      jumlah_kampanye_aktif: c.jumlahKampanyeAktif ?? null,
      tipe_kampanye: [...c.tipeKampanye],
      affiliate_aktif_30hari: c.affiliateAktif30Hari ?? null,
      gmv_affiliate: c.gmvAffiliate ?? null,
      gmv_affiliate_persen: c.gmvAffiliatePersen ?? null,
      top_kreator: c.topKreator.map((k) => ({ nama: k.nama, gmv: k.gmv ?? null })),
      sampel_terkirim: c.sampelTerkirim ?? null,
      jumlah_video_per_bulan: c.jumlahVideoPerBulan ?? null,
      total_views: c.totalViews ?? null,
      gmv_video: c.gmvVideo ?? null,
      jam_live_per_bulan: c.jamLivePerBulan ?? null,
      gmv_live: c.gmvLive ?? null,
    })),
  };
}

/**
 * Inbound: the vendor write body (snake_case) → the domain input (camelCase).
 *
 * It lives here, not in the route, for the reason `assignmentSummaryFromWire`
 * exists: last session a plan-gate route handed a raw wire body to a domain
 * function that reads camelCase, every field arrived `undefined`, and a valid
 * request was rejected with a message blaming the caller. One translation site,
 * used by both the create and the update route.
 *
 * Missing fields become empty strings / nulls rather than being dropped, so the
 * domain's own validation produces the BI message — the route never decides
 * whether a payload is complete.
 */
export function vendorInputFromWire(v: unknown): vendor.VendorInput {
  const b = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  const dokumen = Array.isArray(b.dokumen)
    ? b.dokumen
        .filter((d): d is Record<string, unknown> => typeof d === 'object' && d !== null)
        .map((d) => ({ nama: String(d.nama ?? ''), url: String(d.url ?? '') }))
    : [];
  return {
    namaVendor: String(b.nama_vendor ?? ''),
    jenisLayanan: (b.jenis_layanan ?? '') as vendor.VendorService,
    picNama: String(b.pic_nama ?? ''),
    picKontak: String(b.pic_kontak ?? ''),
    skemaBiaya: (b.skema_biaya ?? '') as vendor.VendorFeeScheme,
    tarif: b.tarif === undefined || b.tarif === null ? null : String(b.tarif),
    bagiHasilPersen:
      b.bagi_hasil_persen === undefined || b.bagi_hasil_persen === null
        ? null
        : Number(b.bagi_hasil_persen),
    catatanKinerja: String(b.catatan_kinerja ?? ''),
    dokumen,
  };
}

/** Inbound: the Strategi header body (§ contract window + G-0 + F-7). */
export function strategiHeaderFromWire(v: unknown): strategi.StrategiHeaderInput {
  const b = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  return {
    durasiKontrakBulan: Number(b.durasi_kontrak_bulan ?? 0),
    tanggalMulaiKontrak: String(b.tanggal_mulai_kontrak ?? ''),
    tanggalAkhirKontrak: String(b.tanggal_akhir_kontrak ?? ''),
    tanggalMulaiSiklus:
      b.tanggal_mulai_siklus === undefined || b.tanggal_mulai_siklus === null
        ? null
        : String(b.tanggal_mulai_siklus),
    toleransiOverPersen:
      b.toleransi_over_persen === undefined || b.toleransi_over_persen === null
        ? null
        : Number(b.toleransi_over_persen),
  };
}

function asRecords(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v)
    ? v.filter((x): x is Record<string, unknown> => typeof x === 'object' && x !== null)
    : [];
}

function str(v: unknown): string {
  return v === undefined || v === null ? '' : String(v);
}

function strOrNull(v: unknown): string | null {
  return v === undefined || v === null || v === '' ? null : String(v);
}

function numOrNull(v: unknown): number | null {
  return v === undefined || v === null || v === '' ? null : Number(v);
}

function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.map((x) => String(x)) : [];
}

/**
 * Inbound: Section A — Konteks Klien & Bisnis (A-05).
 *
 * Absent fields become `null`/`[]` rather than being dropped, so the domain's own
 * validator decides what is invalid and produces the BI message. The route never
 * gets to rule on completeness — and here that matters more than usual, because
 * an incomplete Section A is the NORMAL state of an autosaving draft.
 */
export function strategiKonteksFromWire(v: unknown): strategi.KonteksInput {
  const b = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  return {
    namaBrand: strOrNull(b.nama_brand),
    kategoriUtama: strOrNull(b.kategori_utama),
    subKategori: strList(b.sub_kategori),
    modelBisnis: (strOrNull(b.model_bisnis) as strategi.BusinessModel | null) ?? null,
    marginKotorPersen: numOrNull(b.margin_kotor_persen),
    posisiHarga: (strOrNull(b.posisi_harga) as strategi.PricePosition | null) ?? null,
    usp: strList(b.usp),
    kapasitasStok: (strOrNull(b.kapasitas_stok) as strategi.StockCapacity | null) ?? null,
    leadTimeRestockHari: numOrNull(b.lead_time_restock_hari),
    plafonUnitPerBulan: numOrNull(b.plafon_unit_per_bulan),
    titikKirimKota: strOrNull(b.titik_kirim_kota),
    titikKirimDetail: strOrNull(b.titik_kirim_detail),
    ekspektasiKlien: strOrNull(b.ekspektasi_klien),
    riwayatAgensi: strOrNull(b.riwayat_agensi),
    pantanganKlien: strList(b.pantangan_klien),
    pantanganKlienTidakAda: b.pantangan_klien_tidak_ada === true,
    decisionMaker: asRecords(b.decision_maker).map((d) => ({
      nama: str(d.nama),
      jabatan: str(d.jabatan),
      berhakApprove: d.berhak_approve === true,
      jalurEskalasi: str(d.jalur_eskalasi),
    })),
    slaKlienJam: numOrNull(b.sla_klien_jam),
    slaKlienCatatan: strOrNull(b.sla_klien_catatan),
    asetDariKlien: strList(b.aset_dari_klien),
    asetDariKlienTidakAda: b.aset_dari_klien_tidak_ada === true,
    asetCatatan: strOrNull(b.aset_catatan),
  };
}

/** Inbound: A-15 matrix rows (A-16 rides on `memblokir` + the target date). */
export function strategiAksesFromWire(v: unknown): strategi.AksesInput[] {
  return asRecords(v).map((a) => ({
    channel: str(a.channel) as strategi.AccessChannel,
    akses: str(a.akses) as strategi.AccessKind,
    status: str(a.status) as strategi.AccessState,
    memblokir: a.memblokir === true,
    targetTanggalBeres: strOrNull(a.target_tanggal_beres),
    catatan: str(a.catatan),
  }));
}

/** Inbound: Section B-0 channel blocks plus the B-2…B-9 groups (A-06). */
export function strategiChannelsFromWire(v: unknown): strategi.ChannelInput[] {
  return asRecords(v).map((c) => ({
    channel: str(c.channel) as strategi.Channel,
    channelLain: strOrNull(c.channel_lain),
    statusChannel: str(c.status_channel) as strategi.ChannelState,
    namaToko: str(c.nama_toko),
    urlToko: str(c.url_toko),
    umurTokoBulan: numOrNull(c.umur_toko_bulan),
    badge: strOrNull(c.badge),
    targetTanggalLive: strOrNull(c.target_tanggal_live),
    prasyaratPembukaan: Array.isArray(c.prasyarat_pembukaan)
      ? c.prasyarat_pembukaan.map((p) => String(p))
      : [],
    sumberData: strOrNull(c.sumber_data),
    tanggalAmbilData: strOrNull(c.tanggal_ambil_data),
    lampiran: strOrNull(c.lampiran),
    periodeBaselineBulan: numOrNull(c.periode_baseline_bulan),
    periodeMulai: strOrNull(c.periode_mulai),
    periodeAkhir: strOrNull(c.periode_akhir),
    periodeReferensiPdt: strOrNull(c.periode_referensi_pdt),
    alasanPeriodePendek: strOrNull(c.alasan_periode_pendek),
    prioritas: strOrNull(c.prioritas) as strategi.ChannelPrioritas | null,
    prioritasAlasan: strOrNull(c.prioritas_alasan),
    catatanPeriodePendek: strOrNull(c.catatan_periode_pendek),
    // Section B (A-06). Numbers stay `null` when absent for the same reason the
    // baseline months do: Rule 5 distinguishes blank from `0`, and coercing here
    // would erase the distinction before the validator ever sees it.
    pengunjungPerBulan: numOrNull(c.pengunjung_per_bulan),
    conversionRatePersen: numOrNull(c.conversion_rate_persen),
    trafikOrganikPersen: numOrNull(c.trafik_organik_persen),
    trafikIklanPersen: numOrNull(c.trafik_iklan_persen),
    trafikAffiliatePersen: numOrNull(c.trafik_affiliate_persen),
    trafikLivePersen: numOrNull(c.trafik_live_persen),
    trafikVideoPersen: numOrNull(c.trafik_video_persen),
    trafikLuarPersen: numOrNull(c.trafik_luar_persen),
    entryPointUtama: (strOrNull(c.entry_point_utama) as strategi.EntryPoint | null) ?? null,
    entryPointCatatan: strOrNull(c.entry_point_catatan),
    skuListed: numOrNull(c.sku_listed),
    skuAktif: numOrNull(c.sku_aktif),
    skuPareto80: numOrNull(c.sku_pareto_80),
    topSku: asRecords(c.top_sku).map((s) => ({
      nama: str(s.nama),
      gmv: str(s.gmv),
      unitTerjual: Number(s.unit_terjual ?? 0),
      hargaJual: str(s.harga_jual),
      marginPersen: Number(s.margin_persen ?? 0),
    })),
    skuSlowMoving: numOrNull(c.sku_slow_moving),
    skuStokKritis: strList(c.sku_stok_kritis),
    listingLayakPersen: numOrNull(c.listing_layak_persen),
    ratingToko: numOrNull(c.rating_toko),
    jumlahUlasan: numOrNull(c.jumlah_ulasan),
    chatResponseRatePersen: numOrNull(c.chat_response_rate_persen),
    chatResponseMenit: numOrNull(c.chat_response_menit),
    pesananTerlambatPersen: numOrNull(c.pesanan_terlambat_persen),
    poinPenalti: numOrNull(c.poin_penalti),
    catatanPenalti: strOrNull(c.catatan_penalti),
    temaKeluhan: strList(c.tema_keluhan),
    tipeKampanye: strList(c.tipe_kampanye),
    tipeKampanyeTidakAda: c.tipe_kampanye_tidak_ada === true,
    jumlahKampanyeAktif: numOrNull(c.jumlah_kampanye_aktif),
    topKeyword: asRecords(c.top_keyword).map((k) => ({
      keyword: str(k.keyword),
      jumlahOrder: Number(k.jumlah_order ?? 0),
    })),
    kampanyeBoncos: asRecords(c.kampanye_boncos).map((k) => ({
      nama: str(k.nama),
      spend: str(k.spend),
    })),
    affiliateAktif30Hari: numOrNull(c.affiliate_aktif_30hari),
    gmvAffiliate: strOrNull(c.gmv_affiliate),
    gmvAffiliatePersen: numOrNull(c.gmv_affiliate_persen),
    komisiOpenPersen: numOrNull(c.komisi_open_persen),
    komisiTargetPersen: numOrNull(c.komisi_target_persen),
    topKreator: asRecords(c.top_kreator).map((k) => ({ nama: str(k.nama), gmv: str(k.gmv) })),
    programSampel: (strOrNull(c.program_sampel) as strategi.SampleProgram | null) ?? null,
    programSampelCatatan: strOrNull(c.program_sampel_catatan),
    jumlahVideoPerBulan: numOrNull(c.jumlah_video_per_bulan),
    totalViews: numOrNull(c.total_views),
    gmvVideo: strOrNull(c.gmv_video),
    jamLivePerBulan: numOrNull(c.jam_live_per_bulan),
    gmvLive: strOrNull(c.gmv_live),
    hostLive: (strOrNull(c.host_live) as strategi.LiveHost | null) ?? null,
    studioLive: (strOrNull(c.studio_live) as strategi.StudioState | null) ?? null,
    studioCatatan: strOrNull(c.studio_catatan),
    voucherAktifTidakAda: c.voucher_aktif_tidak_ada === true,
    voucherAktif: asRecords(c.voucher_aktif).map((v2) => ({
      tipe: str(v2.tipe),
      nilai: str(v2.nilai),
      syarat: str(v2.syarat),
    })),
    programPlatform: strList(c.program_platform),
    programPlatformTidakAda: c.program_platform_tidak_ada === true,
    bebanPromoPersen: numOrNull(c.beban_promo_persen),
    kompetitor: asRecords(c.kompetitor).map((k) => ({
      nama: str(k.nama),
      url: str(k.url),
      hargaSebanding: str(k.harga_sebanding),
      estimasiPenjualanBulan: str(k.estimasi_penjualan_bulan),
      // M22-K6 — kosong → null/[]; validator domain yang menilai isinya.
      isiKemasan: strOrNull(k.isi_kemasan),
      satuan: strOrNull(k.satuan),
      rating: strOrNull(k.rating),
      aktivitas: strList(k.aktivitas) as strategi.KompetitorAktivitas[],
      tanggalPengamatan: strOrNull(k.tanggal_pengamatan),
    })),
    kompetitorLebihBaik: strList(c.kompetitor_lebih_baik),
    kompetitorCatatan: strOrNull(c.kompetitor_catatan),
    celahKompetitor: strOrNull(c.celah_kompetitor),
  }));
}

/**
 * Inbound: B-1 / B-5 monthly rows.
 *
 * Absent numbers are passed through as `null`, NOT coerced to 0: Rule 5 says
 * blank is invalid and `0` is a valid answer, so silently turning one into the
 * other would defeat the only rule this section has.
 */
export function strategiBaselineFromWire(v: unknown): strategi.BaselineInput[] {
  return asRecords(v).map((m) => ({
    monthIndex: Number(m.month_index ?? 0),
    gmv: strOrNull(m.gmv),
    jumlahPesanan: numOrNull(m.jumlah_pesanan),
    persenBatal: numOrNull(m.persen_batal),
    adSpend: strOrNull(m.ad_spend),
    roas: numOrNull(m.roas),
    acos: numOrNull(m.acos),
  }));
}

/** Inbound: D-1 / D-2 / D-4 target rows. */
export function strategiTargetsFromWire(v: unknown): strategi.TargetInput[] {
  return asRecords(v).map((t) => ({
    channel: str(t.channel),
    monthIndex: Number(t.month_index ?? 0),
    metric: str(t.metric) as strategi.TargetMetric,
    nilaiFloor: strOrNull(t.nilai_floor),
    nilaiStretch: str(t.nilai_stretch),
    // `sumber_floor` is deliberately NOT read from the wire (O57 item (b)): it is
    // the approval path, set by the server at Head approval. Accepting it here
    // would let the AM who types the floor also declare it approved.
  }));
}

/** Inbound: D-8 / D-9 assumptions. */
export function strategiAssumptionsFromWire(v: unknown): strategi.AssumptionInput[] {
  return asRecords(v).map((a) => ({
    kode: str(a.kode),
    asumsi: str(a.asumsi),
    pemilik: str(a.pemilik),
    caraVerifikasi: str(a.cara_verifikasi),
    status: (strOrNull(a.status) as strategi.AssumptionState | null) ?? undefined,
    targetTerkait: Array.isArray(a.target_terkait) ? a.target_terkait.map((k) => String(k)) : [],
  }));
}

/**
 * Inbound: Section D-5 + D-6 (A-08).
 *
 * The three horizons pass through as `undefined` when the key is ABSENT and as
 * `null`/`''` when the form cleared them — `saveKpi` collapses both to `null`, so
 * the distinction dies here rather than becoming a third state the gate has to
 * know about. `leading_indicator` is not narrowed to the enum here: an unknown
 * value must reach the domain to be refused with the BI message, not be silently
 * dropped on the way in.
 */
export function strategiKpiFromWire(v: unknown): strategi.KpiInput {
  const b = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  return {
    definisiBerhasil30: strOrNull(b.definisi_berhasil_30),
    definisiBerhasil60: strOrNull(b.definisi_berhasil_60),
    definisiBerhasil90: strOrNull(b.definisi_berhasil_90),
    leadingIndicator: Array.isArray(b.leading_indicator)
      ? (b.leading_indicator.map((k) => String(k)) as strategi.LeadingIndicator[])
      : [],
  };
}

/**
 * Inbound: Section E/H narrative fields (A-09a).
 *
 * Absent key and cleared key both collapse to `null` in `saveNarasi`, so the
 * distinction dies here rather than becoming a third state the submit gate has to
 * know about — same contract as `strategiKpiFromWire`.
 */
export function strategiNarasiFromWire(v: unknown): strategi.NarasiInput {
  const b = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  return {
    growthThesis: strOrNull(b.growth_thesis),
    urutanEksekusiAlasan: strOrNull(b.urutan_eksekusi_alasan),
    skenarioMundur: strOrNull(b.skenario_mundur),
    kondisiStopScope: strOrNull(b.kondisi_stop_scope),
  };
}

/** Inbound: Section D-7 Sanggahan Target (A-08). */
export function strategiSanggahanFromWire(v: unknown): strategi.SanggahanInput {
  const b = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  return {
    alasan: str(b.alasan),
    // Currency stays a STRING across the wire (frozen invariant: integer minor
    // units, never a float). `Number()` here would reintroduce the drift the
    // money rules exist to prevent.
    angkaPembanding: str(b.angka_pembanding),
    targetRealistis: str(b.target_realistis),
  };
}

/** Inbound: Section E pillars. */
export function strategiPillarsFromWire(v: unknown): strategi.PillarInput[] {
  return asRecords(v).map((p, i) => ({
    jenis: str(p.jenis) as strategi.PillarKind,
    channel: strOrNull(p.channel),
    urutan: numOrNull(p.urutan) ?? i,
    sku: strOrNull(p.sku),
    peran: strOrNull(p.peran),
    aksi: str(p.aksi),
    target: str(p.target),
    hargaNormal: strOrNull(p.harga_normal),
    hargaPromo: strOrNull(p.harga_promo),
    floorPrice: strOrNull(p.floor_price),
    vendorId: strOrNull(p.vendor_id),
    slotJam: numOrNull(p.slot_jam),
    tarif: strOrNull(p.tarif),
    targetGmvPerJam: strOrNull(p.target_gmv_per_jam),
    detail: (typeof p.detail === 'object' && p.detail !== null ? p.detail : {}) as Record<
      string,
      unknown
    >,
  }));
}

/** Inbound: Section F resource commitments. */
export function strategiResourcesFromWire(v: unknown): strategi.ResourceInput[] {
  return asRecords(v).map((r) => ({
    jenis: str(r.jenis) as strategi.ResourceKind,
    channel: strOrNull(r.channel),
    divisi: strOrNull(r.divisi),
    nilai: strOrNull(r.nilai),
    jumlah: numOrNull(r.jumlah),
    satuan: strOrNull(r.satuan),
    sumberDana: (strOrNull(r.sumber_dana) as 'klien' | 'paket_mea' | null) ?? null,
    vendorId: strOrNull(r.vendor_id),
    skemaBiaya: strOrNull(r.skema_biaya),
    catatan: str(r.catatan),
  }));
}

/** Inbound: H-1 risk register. */
export function strategiRisksFromWire(v: unknown): strategi.RiskInput[] {
  return asRecords(v).map((r, i) => ({
    risiko: str(r.risiko),
    dampak: str(r.dampak) as strategi.RiskLevel,
    kemungkinan: str(r.kemungkinan) as strategi.RiskLevel,
    mitigasi: str(r.mitigasi),
    pic: str(r.pic),
    urutan: numOrNull(r.urutan) ?? i,
  }));
}

// ---------------------------------------------------------------------------
// Section E-12 / G / H-2 / I inbound parsers (A-09b)
// ---------------------------------------------------------------------------

/** Inbound: E-12 client dependencies. */
export function strategiKetergantunganFromWire(v: unknown): strategi.KetergantunganInput[] {
  return asRecords(v).map((k, i) => ({
    item: str(k.item),
    kapan: str(k.kapan),
    konsekuensi: str(k.konsekuensi),
    urutan: numOrNull(k.urutan) ?? i,
  }));
}

/**
 * Inbound: Section G — G-1 phases, G-2 big dates, G-3/G-4 review cadence.
 *
 * A missing `fase`/`tanggal_besar` key parses to `[]`, which CLEARS the list.
 * That is the same contract every other list endpoint here has (pillars, risks,
 * akses): the body is the new state, not a patch. The submit gate is what
 * reports an empty G-1 as `G-1` still missing.
 */
export function strategiKalenderFromWire(v: unknown): strategi.KalenderInput {
  const b = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  return {
    fase: asRecords(b.fase).map((f, i) => ({
      nama: str(f.nama),
      tanggalMulai: str(f.tanggal_mulai),
      tanggalAkhir: str(f.tanggal_akhir),
      tujuan: str(f.tujuan),
      kriteriaLulus: str(f.kriteria_lulus),
      urutan: numOrNull(f.urutan) ?? i,
    })),
    tanggalBesar: asRecords(b.tanggal_besar).map((t, i) => ({
      tanggal: str(t.tanggal),
      nama: str(t.nama),
      peran: str(t.peran),
      urutan: numOrNull(t.urutan) ?? i,
    })),
    reviewKlienFrekuensi: strOrNull(b.review_klien_frekuensi),
    reviewKlienFormat: strOrNull(b.review_klien_format),
    reviewKlienPic: strOrNull(b.review_klien_pic),
    reviewInternalFrekuensi: strOrNull(b.review_internal_frekuensi),
  };
}

/** Inbound: H-2 declared revision triggers. */
export function strategiTriggerRevisiFromWire(v: unknown): strategi.TriggerRevisiInput[] {
  return asRecords(v).map((t, i) => ({
    kode: str(t.kode) as strategi.TriggerRevisiCode,
    // A COUNT, not money — see StrategiTriggerRevisiWire.
    ambang: numOrNull(t.ambang),
    catatan: strOrNull(t.catatan),
    urutan: numOrNull(t.urutan) ?? i,
  }));
}

/** Inbound: Section I — I-2 dispatch order, I-3 report metrics, I-4 notes. */
export function strategiHandoffFromWire(v: unknown): strategi.HandoffInput {
  const b = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  return {
    dispatch: asRecords(b.dispatch).map((d, i) => ({
      divisi: str(d.divisi) as strategi.DispatchDivision,
      urutan: numOrNull(d.urutan) ?? i + 1,
      catatan: strOrNull(d.catatan),
    })),
    metrikLaporanKlien: Array.isArray(b.metrik_laporan_klien)
      ? (b.metrik_laporan_klien.map((m) => String(m)) as strategi.LaporanMetric[])
      : [],
  };
}

/** Inbound: the Rule 13 revision declaration (trigger + reason + broken assumptions). */
export function strategiRevisionFromWire(v: unknown): strategi.RevisionInput {
  const b = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  return {
    triggerRevisi: Array.isArray(b.trigger_revisi) ? b.trigger_revisi.map((t) => String(t)) : [],
    alasanRevisi: str(b.alasan_revisi),
    asumsiGugur: Array.isArray(b.asumsi_gugur) ? b.asumsi_gugur.map((a) => String(a)) : [],
  };
}

// ---------------------------------------------------------------------------
// Section C inbound parsers (A-07)
// ---------------------------------------------------------------------------

/** Inbound: PUT /strategi/{id}/diagnosa body → DiagnosaPayload. */
export function strategiDiagnosaFromWire(v: unknown): strategi.DiagnosaPayload {
  const b = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  return {
    diagnosa: asRecords(b.diagnosa).map((d) => ({
      channel: str(d.channel),
      bottleneck: str(d.bottleneck) as strategi.BottleneckKind,
      alasan: str(d.alasan),
      akarMasalah: strOrNull(d.akar_masalah),
      gapKompetitor: strOrNull(d.gap_kompetitor),
    })),
    quickWins: asRecords(b.quick_wins).map((q, i) => ({
      aksi: str(q.aksi),
      channel: str(q.channel),
      picDivisi: str(q.pic_divisi),
      dampakDiharapkan: str(q.dampak_diharapkan),
      urutan: numOrNull(q.urutan) ?? i,
    })),
    risikoStruktural: asRecords(b.risiko_struktural).map((r, i) => ({
      risiko: str(r.risiko),
      urutan: numOrNull(r.urutan) ?? i,
    })),
    prasyaratKlien: asRecords(b.prasyarat_klien).map((p, i) => ({
      item: str(p.item),
      picKlien: str(p.pic_klien),
      deadline: strOrNull(p.deadline),
      urutan: numOrNull(p.urutan) ?? i,
    })),
  };
}

// ===========================================================================
// Modul Interview ("Kelola Klien" tab 1) — langkah 6
// ===========================================================================
//
// The domain read-models speak camelCase; web-internal consumes snake_case.
// Missing keys are more dangerous than nulls (O43: a blank page behind a 200),
// so every field is emitted explicitly — `null`, never omitted.

export interface InterviewWire {
  id: string;
  client_id: string;
  contract_id: string | null;
  service_id: string | null;
  am_pengisi_id: string;
  acting_for_am_id: string | null;
  sales_closing_id: string | null;
  status: string;
  versi_no: number;
  interview_induk_id: string | null;
  versi_sebelumnya_id: string | null;
  interview_profile: string;
  retroaktif: boolean;
  alasan_kekosongan: string | null;
  alasan_pembatalan: string | null;
  /** LSEB-53: centang "Toko baru (belum ada baseline 3 bulan)". */
  toko_baru: boolean;
  created_at: string;
  created_by: string;
}

export interface InterviewJadwalWire {
  tanggal_waktu: string | null;
  durasi_menit: number | null;
  format: string | null;
  lokasi_link: string | null;
  peserta_klien: unknown;
  peserta_mea: unknown;
  catatan_persiapan: string | null;
  data_diminta: unknown;
}

export interface InterviewKualifikasiWire {
  skor_kualifikasi: number;
  skor_per_blok: unknown;
  verdict_kualifikasi: string;
  hambatan_mendasar: unknown;
  prasyarat_status: string;
  margin_bersih: number | null;
  margin_bersih_basis: string;
  margin_kotor: number | null;
  margin_derivasi_input: unknown;
  kualitas_data: string;
  bep_roas: number | null;
  rasio_target: number | null;
  dihitung_pada: string;
}

export interface InterviewAnswerWire {
  section: string;
  field_key: string;
  nilai_teks: string | null;
  nilai_angka: number | null;
  nilai_uang: string | null;
  nilai_bool: boolean | null;
  nilai_enum: string | null;
  nilai_jsonb: unknown;
  sumber_angka: string | null;
  dasar_estimasi: string | null;
}

/**
 * Riset Awal — langkah 1 of "Kelola Klien". `durasi_menit` is DERIVED server-side
 * from the two anchors (there is no duration column); it stays `null` while the
 * work is running, which the UI renders as `—`.
 */
export interface InterviewRisetAwalWire {
  interview_id: string;
  status: string;
  dimulai_pada: string;
  dimulai_oleh: string;
  disubmit_pada: string | null;
  disubmit_oleh: string | null;
  durasi_menit: number | null;
  retroaktif: boolean;
  /** Link dokumen Riset Awal (opsional, 2026-11-27). Explicit null, never omitted (O43). */
  link_riset_awal: string | null;
}

export interface InterviewDetailWire {
  interview: InterviewWire;
  riset_awal: InterviewRisetAwalWire | null;
  jadwal: InterviewJadwalWire | null;
  kualifikasi: InterviewKualifikasiWire | null;
  answers: InterviewAnswerWire[];
}

/** verdict + prasyarat ONLY — the Sales-facing surface. */
export interface InterviewVerdictWire {
  interview_id: string;
  verdict: string;
  prasyarat_status: string;
}

/** One row of the client's interview log (list surface). */
export interface InterviewListRowWire {
  id: string;
  client_id: string;
  service_id: string | null;
  status: string;
  versi_no: number;
  interview_profile: string;
  retroaktif: boolean;
  verdict: string | null;
  prasyarat_status: string | null;
  skor_kualifikasi: number | null;
  riset_awal_status: string | null;
  riset_awal_dimulai_pada: string | null;
  riset_awal_disubmit_pada: string | null;
  riset_awal_durasi_menit: number | null;
  created_at: string;
}

export function interviewListToWire(rows: interview.InterviewListRow[]): InterviewListRowWire[] {
  return rows.map((r) => ({
    id: r.id,
    client_id: r.clientId,
    service_id: r.serviceId,
    status: r.status,
    versi_no: r.versiNo,
    interview_profile: r.interviewProfile,
    retroaktif: r.retroaktif,
    verdict: r.verdict,
    prasyarat_status: r.prasyaratStatus,
    skor_kualifikasi: r.skorKualifikasi,
    riset_awal_status: r.risetAwalStatus,
    riset_awal_dimulai_pada: r.risetAwalDimulaiPada,
    riset_awal_disubmit_pada: r.risetAwalDisubmitPada,
    riset_awal_durasi_menit: r.risetAwalDurasiMenit,
    created_at: r.createdAt,
  }));
}

/**
 * One measured step of the Kelola Klien timeline. `hari_kerja` is working days
 * (Mon–Fri minus `hari_libur`) computed server-side — `null` while the step has
 * not started, which the UI renders as `—`.
 */
export interface TimelineStepWire {
  langkah: number;
  nama: string;
  mulai_pada: string | null;
  selesai_pada: string | null;
  hari_kerja: number | null;
  target_hari: number;
  batas_hari: number;
  status: string;
  selesai: boolean;
}

export interface KelolaKlienTimelineWire {
  interview_id: string;
  config_version: number;
  langkah: TimelineStepWire[];
}

export function kelolaKlienTimelineToWire(t: interview.KelolaKlienTimeline): KelolaKlienTimelineWire {
  return {
    interview_id: t.interviewId,
    config_version: t.configVersion,
    langkah: t.langkah.map((s) => ({
      langkah: s.langkah,
      nama: s.nama,
      mulai_pada: s.mulaiPada,
      selesai_pada: s.selesaiPada,
      hari_kerja: s.hariKerja,
      target_hari: s.targetHari,
      batas_hari: s.batasHari,
      status: s.status,
      selesai: s.selesai,
    })),
  };
}

/** One row of the national-holiday calendar (admin plane). */
export interface HariLiburWire {
  tanggal: string;
  keterangan: string;
  created_at: string;
  created_by: string;
}

export function hariLiburToWire(h: admin.HariLibur): HariLiburWire {
  return {
    tanggal: h.tanggal,
    keterangan: h.keterangan,
    created_at: h.createdAt,
    created_by: h.createdBy,
  };
}

/** Satu band `price_segment_bands`; `max_idr` null = tak terbatas (band terakhir). */
export interface PriceSegmentBandWire {
  segment: string;
  max_idr: number | null;
}

/** PX-M2a — the calibration value shape, apa adanya (PRD §4.5). */
export interface EligibilityPolicyValueWire {
  sales_threshold_idr: number;
  threshold_basis: string;
  threshold_window_days: number;
  commission_floor_pct: number | null;
  require_stock_in: boolean;
  platforms: string[];
  /** `null` = versi tanpa band (hanya versi 1, riwayat). */
  price_segment_bands: PriceSegmentBandWire[] | null;
}

/** One versioned Product Exchange eligibility-policy row (Director-only, PX-M2a). */
export interface EligibilityPolicyWire {
  versi: number;
  nilai: EligibilityPolicyValueWire;
  aktif: boolean;
  catatan: string | null;
  dibuat_pada: string;
  dibuat_oleh: string;
}

export function eligibilityPolicyToWire(p: productexchange.EligibilityPolicy): EligibilityPolicyWire {
  return {
    versi: p.versi,
    nilai: {
      sales_threshold_idr: p.nilai.salesThresholdIdr,
      threshold_basis: p.nilai.thresholdBasis,
      threshold_window_days: p.nilai.thresholdWindowDays,
      commission_floor_pct: p.nilai.commissionFloorPct,
      require_stock_in: p.nilai.requireStockIn,
      platforms: p.nilai.platforms,
      price_segment_bands:
        p.nilai.priceSegmentBands?.map((b) => ({ segment: b.segment, max_idr: b.maxIdr })) ?? null,
    },
    aktif: p.aktif,
    catatan: p.catatan,
    dibuat_pada: p.dibuatPada.toISOString(),
    dibuat_oleh: p.dibuatOleh,
  };
}

/** G2-02 — satu ambang `{good, warn}` `pdt_benchmark.nilai` (PDT-21 Rule 25). */
export interface PdtBenchBandWire {
  good: number;
  warn: number;
}

/** One versioned `pdt_benchmark` row (Director-only, `pdt.canKelolaBenchmark`). Preseden `EligibilityPolicyWire`. */
export interface PdtBenchmarkVersiWire {
  platform: string;
  versi: number;
  nilai: Record<string, PdtBenchBandWire>;
  aktif: boolean;
  catatan: string | null;
  dibuat_pada: string;
  dibuat_oleh: string;
}

export function pdtBenchmarkVersiToWire(v: pdt.PdtBenchmarkVersi): PdtBenchmarkVersiWire {
  return {
    platform: v.platform,
    versi: v.versi,
    nilai: v.nilai,
    aktif: v.aktif,
    catatan: v.catatan,
    dibuat_pada: v.dibuatPada.toISOString(),
    dibuat_oleh: v.dibuatOleh,
  };
}

// ---------------------------------------------------------------------------
// Product Exchange M3-B — Kandidat/Katalog/laporan kreator_kosong. Angka
// mentah (BUKAN pra-format "Rp. …") — pola sama `EligibilityPolicyValueWire`
// di atas, FE (`web-internal/src/lib/px.ts`) memformat lokal (preseden
// `adsscanner-ui.ts`/`skuscreener-ui.ts` `fmtRupiah`).
// ---------------------------------------------------------------------------

export interface PxKandidatWire {
  client_platform_id: number;
  platform_product_id: string;
  nama_produk: string | null;
  client_id: string;
  nama_toko: string;
  platform: string;
  kategori_platform: string | null;
  harga_satuan: number | null;
  gmv_30d: number | null;
  level2_category: string | null;
  price_segment: string | null;
  verdict: string;
  lapis_gagal: number | null;
  dihitung_pada: string;
}

export function pxKandidatToWire(k: productexchange.PxKandidat): PxKandidatWire {
  return {
    client_platform_id: k.clientPlatformId,
    platform_product_id: k.platformProductId,
    nama_produk: k.namaProduk,
    client_id: k.clientId,
    nama_toko: k.namaToko,
    platform: k.platform,
    kategori_platform: k.kategoriPlatform,
    harga_satuan: k.hargaSatuan,
    gmv_30d: k.gmv30d,
    level2_category: k.level2Category,
    price_segment: k.priceSegment,
    verdict: k.verdict,
    lapis_gagal: k.lapisGagal,
    dihitung_pada: k.dihitungPada.toISOString(),
  };
}

export interface PxKandidatVerdictWire {
  client_platform_id: number;
  platform_product_id: string;
  verdict: string;
  lapis_gagal: number | null;
  level2_category: string | null;
  price_segment: string | null;
}

export function pxKandidatVerdictToWire(v: productexchange.PxKandidatVerdict): PxKandidatVerdictWire {
  return {
    client_platform_id: v.clientPlatformId,
    platform_product_id: v.platformProductId,
    verdict: v.verdict,
    lapis_gagal: v.lapisGagal,
    level2_category: v.level2Category,
    price_segment: v.priceSegment,
  };
}

export interface PxKatalogItemWire {
  client_platform_id: number;
  platform_product_id: string;
  nama_produk: string | null;
  platform: string;
  client_id: string;
  nama_toko: string;
  level2_category: string | null;
  price_segment: string | null;
  sudah_afiliasi: boolean;
  dihitung_pada: string;
}

export function pxKatalogItemToWire(i: productexchange.PxKatalogItem): PxKatalogItemWire {
  return {
    client_platform_id: i.clientPlatformId,
    platform_product_id: i.platformProductId,
    nama_produk: i.namaProduk,
    platform: i.platform,
    client_id: i.clientId,
    nama_toko: i.namaToko,
    level2_category: i.level2Category,
    price_segment: i.priceSegment,
    sudah_afiliasi: i.sudahAfiliasi,
    dihitung_pada: i.dihitungPada.toISOString(),
  };
}

export interface PxCoverageMetaWire {
  batch_key: string | null;
  snapshot_at: string | null;
  umur_hari: number | null;
  basi: boolean;
}

export function pxCoverageMetaToWire(m: productexchange.PxCoverageMeta): PxCoverageMetaWire {
  return {
    batch_key: m.batchKey,
    snapshot_at: m.snapshotAt === null ? null : m.snapshotAt.toISOString(),
    umur_hari: m.umurHari,
    basi: m.basi,
  };
}

export interface PxKreatorKosongWire {
  level2_category: string;
  price_segment: string;
  jumlah_produk: number;
  jumlah_klien: number;
}

export function pxKreatorKosongToWire(k: productexchange.PxKreatorKosong): PxKreatorKosongWire {
  return {
    level2_category: k.level2Category,
    price_segment: k.priceSegment,
    jumlah_produk: k.jumlahProduk,
    jumlah_klien: k.jumlahKlien,
  };
}

/** `GET /px/kategori-options` respons — Rule 10/11: `tersaring:false` PERMANEN (M3-03 ditutup 2026-09-16, opsi (c)), agar UI menulis catatan Rule 11 apa adanya. */
export interface PxKategoriOptionWire {
  options: string[];
  tersaring: boolean;
}

export function pxKategoriOptionsToWire(options: readonly string[]): PxKategoriOptionWire {
  return { options: [...options], tersaring: false };
}

export function interviewRisetAwalToWire(r: interview.RisetAwal): InterviewRisetAwalWire {
  return {
    interview_id: r.interviewId,
    status: r.status,
    dimulai_pada: r.dimulaiPada,
    dimulai_oleh: r.dimulaiOleh,
    disubmit_pada: r.disubmitPada,
    disubmit_oleh: r.disubmitOleh,
    durasi_menit: r.durasiMenit,
    retroaktif: r.retroaktif,
    link_riset_awal: r.linkRisetAwal ?? null,
  };
}

export function interviewToWire(i: interview.Interview): InterviewWire {
  return {
    id: i.id,
    client_id: i.clientId,
    contract_id: i.contractId,
    service_id: i.serviceId,
    am_pengisi_id: i.amPengisiId,
    acting_for_am_id: i.actingForAmId,
    sales_closing_id: i.salesClosingId,
    status: i.status,
    versi_no: i.versiNo,
    interview_induk_id: i.interviewIndukId,
    versi_sebelumnya_id: i.versiSebelumnyaId,
    interview_profile: i.interviewProfile,
    retroaktif: i.retroaktif,
    alasan_kekosongan: i.alasanKekosongan,
    alasan_pembatalan: i.alasanPembatalan,
    toko_baru: i.tokoBaru === true,
    created_at: i.createdAt,
    created_by: i.createdBy,
  };
}

function interviewKualifikasiToWire(k: interview.Kualifikasi): InterviewKualifikasiWire {
  return {
    skor_kualifikasi: k.skorKualifikasi,
    skor_per_blok: k.skorPerBlok,
    verdict_kualifikasi: k.verdictKualifikasi,
    hambatan_mendasar: k.hambatanMendasar,
    prasyarat_status: k.prasyaratStatus,
    margin_bersih: k.marginBersih,
    margin_bersih_basis: k.marginBersihBasis,
    margin_kotor: k.marginKotor,
    margin_derivasi_input: k.marginDerivasiInput,
    kualitas_data: k.kualitasData,
    bep_roas: k.bepRoas,
    rasio_target: k.rasioTarget,
    dihitung_pada: k.dihitungPada,
  };
}

export function interviewDetailToWire(d: interview.InterviewDetail): InterviewDetailWire {
  return {
    interview: interviewToWire(d.interview),
    riset_awal: d.risetAwal ? interviewRisetAwalToWire(d.risetAwal) : null,
    jadwal: d.jadwal
      ? {
          tanggal_waktu: d.jadwal.tanggalWaktu,
          durasi_menit: d.jadwal.durasiMenit,
          format: d.jadwal.format,
          lokasi_link: d.jadwal.lokasiLink,
          peserta_klien: d.jadwal.pesertaKlien,
          peserta_mea: d.jadwal.pesertaMea,
          catatan_persiapan: d.jadwal.catatanPersiapan,
          data_diminta: d.jadwal.dataDiminta,
        }
      : null,
    kualifikasi: d.kualifikasi ? interviewKualifikasiToWire(d.kualifikasi) : null,
    answers: d.answers.map((a) => ({
      section: a.section,
      field_key: a.fieldKey,
      nilai_teks: a.nilaiTeks,
      nilai_angka: a.nilaiAngka,
      nilai_uang: a.nilaiUang,
      nilai_bool: a.nilaiBool,
      nilai_enum: a.nilaiEnum,
      nilai_jsonb: a.nilaiJsonb,
      sumber_angka: a.sumberAngka,
      dasar_estimasi: a.dasarEstimasi,
    })),
  };
}

export function interviewKualifikasiResultToWire(k: interview.Kualifikasi): InterviewKualifikasiWire {
  return interviewKualifikasiToWire(k);
}

export function interviewVerdictToWire(v: interview.InterviewVerdict): InterviewVerdictWire {
  return { interview_id: v.interviewId, verdict: v.verdict, prasyarat_status: v.prasyaratStatus };
}

// --- request-body mappers (snake_case wire → camelCase domain input) ---------

export function interviewCreateFromWire(v: unknown): interview.CreateInterviewInput {
  const b = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  return {
    clientId: String(b.client_id ?? ''),
    contractId: strOrNull(b.contract_id),
    serviceId: strOrNull(b.service_id),
    actingForAmId: strOrNull(b.acting_for_am_id),
    salesClosingId: strOrNull(b.sales_closing_id),
    interviewProfile: b.interview_profile === undefined || b.interview_profile === null ? undefined : String(b.interview_profile),
    retroaktif: b.retroaktif === true,
  };
}

export function interviewJadwalFromWire(v: unknown): interview.JadwalInput {
  const b = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  return {
    tanggalWaktu: strOrNull(b.tanggal_waktu),
    durasiMenit: numOrNull(b.durasi_menit),
    format: strOrNull(b.format),
    lokasiLink: strOrNull(b.lokasi_link),
    catatanPersiapan: strOrNull(b.catatan_persiapan),
  };
}

export function interviewAnswersFromWire(v: unknown): interview.AnswerInput[] {
  return asRecords((v as Record<string, unknown>)?.answers ?? v).map((a) => ({
    section: String(a.section ?? ''),
    fieldKey: String(a.field_key ?? ''),
    nilaiTeks: strOrNull(a.nilai_teks),
    nilaiAngka: numOrNull(a.nilai_angka),
    nilaiUang: a.nilai_uang === undefined || a.nilai_uang === null ? null : BigInt(String(a.nilai_uang)),
    nilaiBool: typeof a.nilai_bool === 'boolean' ? a.nilai_bool : null,
    nilaiEnum: strOrNull(a.nilai_enum),
    nilaiJsonb: a.nilai_jsonb ?? null,
    sumberAngka: strOrNull(a.sumber_angka),
    dasarEstimasi: strOrNull(a.dasar_estimasi),
    wajibKosong: a.wajib_kosong === true,
  }));
}

/** Builds the core KualifikasiInput from a wire body. Money fields are minor-unit
 *  integer strings → bigint; enums are the canonical codes; percentages plain. */
export function interviewScoreFromWire(v: unknown): ivcore.KualifikasiInput {
  const b = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  const bigOrNull = (x: unknown): bigint | null => (x === undefined || x === null || x === '' ? null : BigInt(String(x)));
  const big = (x: unknown): bigint => bigOrNull(x) ?? 0n;
  const reset = b.reset_ekspektasi_tertulis as Record<string, unknown> | null | undefined;
  return {
    marginBersih: numOrNull(b.margin_bersih),
    marginBersihSumber: (strOrNull(b.margin_bersih_sumber) as ivcore.SumberAngka | null) ?? null,
    marginBersihDasarEstimasi: strOrNull(b.margin_bersih_dasar_estimasi),
    marginKotor: numOrNull(b.margin_kotor),
    komisiPlatformPersen: numOrNull(b.komisi_platform_persen),
    ongkirPersen: numOrNull(b.ongkir_persen),
    ongkirPerPesanan: bigOrNull(b.ongkir_per_pesanan),
    aov: big(b.aov),
    aovSumber: (strOrNull(b.aov_sumber) as ivcore.SumberAngka | null) ?? undefined,
    ruangHarga: String(b.ruang_harga ?? '') as ivcore.RuangHarga,
    modelBisnis: String(b.model_bisnis ?? '') as ivcore.ModelBisnis,
    kesanggupanLonjakan: String(b.kesanggupan_lonjakan ?? '') as ivcore.KesanggupanLonjakan,
    siklusBeliUlang: String(b.siklus_beli_ulang ?? '') as ivcore.SiklusBeliUlang,
    pembedaProduk: String(b.pembeda_produk ?? '') as ivcore.PembedaProduk,
    skuSiap: Number(b.sku_siap ?? 0),
    skuSiapSumber: (strOrNull(b.sku_siap_sumber) as ivcore.SumberAngka | null) ?? undefined,
    penangananChat: String(b.penanganan_chat ?? '') as ivcore.PenangananChat,
    kecepatanApproval: String(b.kecepatan_approval ?? '') as ivcore.KecepatanApproval,
    kesiapanAkses: String(b.kesiapan_akses ?? '') as ivcore.KesiapanAkses,
    omzet: big(b.omzet),
    omzetSumber: (strOrNull(b.omzet_sumber) as ivcore.SumberAngka | null) ?? undefined,
    targetOmzet: big(b.target_omzet),
    targetOmzetSumber: (strOrNull(b.target_omzet_sumber) as ivcore.SumberAngka | null) ?? undefined,
    dayaTahanBudget: String(b.daya_tahan_budget ?? '') as ivcore.DayaTahanBudget,
    resetEkspektasiTertulis:
      reset && reset.target_baru != null
        ? { targetBaru: big(reset.target_baru), disetujuiOleh: String(reset.disetujui_oleh ?? ''), disetujuiPada: String(reset.disetujui_pada ?? '') }
        : null,
    defaultKomisiPlatformPersen: numOrNull(b.default_komisi_platform_persen),
    defaultOngkirPersen: numOrNull(b.default_ongkir_persen),
  };
}

// --- M6D Rekap Hasil Mingguan (Weekly Result Recap, WRR-) — D-09b -----------
//
// Machine #18 (`weekly_result_recap`). The domain read-models are camelCase
// (@cdps/domain recap.ts); these mappers emit the snake_case shapes
// `web-internal/src/lib/recap.ts` consumes. Nullable fields are emitted as an
// explicit `null`, NEVER omitted — a MISSING key blanks the page harder than a
// null one (O43). Serves the D-10 UI.

/** recap.Recap → RecapWire (the recap header). */
export interface RecapWire {
  id: string;
  client_id: string;
  plan_id: string | null;
  iso_year: number;
  iso_week: number;
  minggu_mulai: string;
  minggu_akhir: string;
  status: string;
  pernah_ditutup_otomatis: boolean;
  catatan_pembuka: string | null;
  ditutup_pada: string | null;
  ditutup_oleh: string | null;
  created_at: string;
  created_by: string;
}

/** recap.RecapDivisi → RecapDivisiWire (RM-B per-division production headline). */
export interface RecapDivisiWire {
  recap_id: string;
  divisi: string;
  jumlah_produksi: number;
  rincian: Record<string, unknown>;
  sengketa: string | null;
}

/** recap.RecapMetrik → RecapMetrikWire (RM-C metric row: auto / manual / `—`). */
export interface RecapMetrikWire {
  recap_id: string;
  metrik: string;
  nilai: number | null;
  sumber: string;
  file_bukti: string | null;
  tanggal_ambil: string | null;
  nilai_minggu_lalu: number | null;
  sengketa: string | null;
}

/** recap.RecapCatatan → RecapCatatanWire (RM-D narrative + RM-C9 text-only note). */
export interface RecapCatatanWire {
  recap_id: string;
  yang_bergerak: string | null;
  yang_tertahan: string | null;
  fokus_minggu_depan: string | null;
  bahan_untuk_klien: string | null;
  catatan_metrik_tambahan: string | null;
}

/** recap.RecapCatatanDivisi → RecapCatatanDivisiWire (RM-D6 append-only note). */
export interface RecapCatatanDivisiWire {
  id: number;
  recap_id: string;
  divisi: string;
  catatan: string;
  created_at: string;
  created_by: string;
}

/** recap.RecapServiceAktif → wire (RM-A5 Service Aktif Minggu Ini). */
export interface RecapServiceAktifWire {
  service_id: string;
  service_name: string;
  divisions: string[];
}

/** recap.RecapKeluhanTerkait → wire (RM-D4 Keluhan Terkait). */
export interface RecapKeluhanTerkaitWire {
  id: string;
  source: string;
  severity: string;
  status: string;
  related_ref: string | null;
  created_at: string;
}

/** recap.RecapDetail → RecapDetailWire (the whole recap bundle for the detail page). */
export interface RecapDetailWire {
  recap: RecapWire;
  divisi: RecapDivisiWire[];
  metrik: RecapMetrikWire[];
  catatan: RecapCatatanWire | null;
  catatan_divisi: RecapCatatanDivisiWire[];
  service_aktif: RecapServiceAktifWire[];
  keluhan_terkait: RecapKeluhanTerkaitWire[];
}

/** Maps a domain Recap (camelCase) to the RecapWire shape. */
export function recapToWire(r: recap.Recap): RecapWire {
  return {
    id: r.id,
    client_id: r.clientId,
    plan_id: r.planId,
    iso_year: r.isoYear,
    iso_week: r.isoWeek,
    minggu_mulai: r.mingguMulai,
    minggu_akhir: r.mingguAkhir,
    status: r.status,
    pernah_ditutup_otomatis: r.pernahDitutupOtomatis,
    catatan_pembuka: r.catatanPembuka,
    ditutup_pada: r.ditutupPada,
    ditutup_oleh: r.ditutupOleh,
    created_at: r.createdAt,
    created_by: r.createdBy,
  };
}

/** Maps a domain RecapDivisi to the RecapDivisiWire shape. */
export function recapDivisiToWire(d: recap.RecapDivisi): RecapDivisiWire {
  return {
    recap_id: d.recapId,
    divisi: d.divisi,
    jumlah_produksi: d.jumlahProduksi,
    rincian: d.rincian,
    sengketa: d.sengketa,
  };
}

/** Maps a domain RecapMetrik to the RecapMetrikWire shape. */
export function recapMetrikToWire(m: recap.RecapMetrik): RecapMetrikWire {
  return {
    recap_id: m.recapId,
    metrik: m.metrik,
    nilai: m.nilai,
    sumber: m.sumber,
    file_bukti: m.fileBukti,
    tanggal_ambil: m.tanggalAmbil,
    nilai_minggu_lalu: m.nilaiMingguLalu,
    sengketa: m.sengketa,
  };
}

/** Maps a domain RecapCatatan to the RecapCatatanWire shape. */
export function recapCatatanToWire(c: recap.RecapCatatan): RecapCatatanWire {
  return {
    recap_id: c.recapId,
    yang_bergerak: c.yangBergerak,
    yang_tertahan: c.yangTertahan,
    fokus_minggu_depan: c.fokusMingguDepan,
    bahan_untuk_klien: c.bahanUntukKlien,
    catatan_metrik_tambahan: c.catatanMetrikTambahan,
  };
}

/** Maps a domain RecapCatatanDivisi to the RecapCatatanDivisiWire shape. */
export function recapCatatanDivisiToWire(c: recap.RecapCatatanDivisi): RecapCatatanDivisiWire {
  return {
    id: c.id,
    recap_id: c.recapId,
    divisi: c.divisi,
    catatan: c.catatan,
    created_at: c.createdAt,
    created_by: c.createdBy,
  };
}

/** Maps a domain RecapServiceAktif to the RecapServiceAktifWire shape. */
export function recapServiceAktifToWire(s: recap.RecapServiceAktif): RecapServiceAktifWire {
  return {
    service_id: s.serviceId,
    service_name: s.serviceName,
    divisions: s.divisions,
  };
}

/** Maps a domain RecapKeluhanTerkait to the RecapKeluhanTerkaitWire shape. */
export function recapKeluhanTerkaitToWire(k: recap.RecapKeluhanTerkait): RecapKeluhanTerkaitWire {
  return {
    id: k.id,
    source: k.source,
    severity: k.severity,
    status: k.status,
    related_ref: k.relatedRef,
    created_at: k.createdAt,
  };
}

/** Maps a domain RecapDetail bundle to the RecapDetailWire shape. */
export function recapDetailToWire(d: recap.RecapDetail): RecapDetailWire {
  return {
    recap: recapToWire(d.recap),
    divisi: d.divisi.map(recapDivisiToWire),
    metrik: d.metrik.map(recapMetrikToWire),
    catatan: d.catatan === null ? null : recapCatatanToWire(d.catatan),
    catatan_divisi: d.catatanDivisi.map(recapCatatanDivisiToWire),
    service_aktif: d.serviceAktif.map(recapServiceAktifToWire),
    keluhan_terkait: d.keluhanTerkait.map(recapKeluhanTerkaitToWire),
  };
}

/** Builds the RM-D narrative input from a wire body (full-replace: omitted → null). */
export function recapNarasiFromWire(v: unknown): recap.RecapNarasiInput {
  const b = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  return {
    yangBergerak: strOrNull(b.yang_bergerak),
    yangTertahan: strOrNull(b.yang_tertahan),
    fokusMingguDepan: strOrNull(b.fokus_minggu_depan),
    bahanUntukKlien: strOrNull(b.bahan_untuk_klien),
    catatanMetrikTambahan: strOrNull(b.catatan_metrik_tambahan),
  };
}

/** Builds the RM-C manual-metric input from a wire body (`nilai: null` → `—`). */
export function recapMetrikManualFromWire(v: unknown): recap.RecapMetrikManualInput {
  const b = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  return {
    nilai: numOrNull(b.nilai),
    fileBukti: b.file_bukti === undefined || b.file_bukti === null ? undefined : String(b.file_bukti),
    tanggalAmbil: b.tanggal_ambil === undefined || b.tanggal_ambil === null ? undefined : String(b.tanggal_ambil),
  };
}

// ---------------------------------------------------------------------------
// Riset Awal Baseline (RAB-04/RAB-05) — the per-platform baseline read-model.
// Wire body is snake_case; missing keys are more dangerous than null, so every
// optional field is emitted as explicit null (house convention, wire.ts).
// ---------------------------------------------------------------------------
export interface RisetAwalAnalisaWire {
  id: number;
  client_platform_id: number;
  platform: string;
  metode_baseline: string;
  kondisi_toko: string;
  skor: number | null;
  benchmark_versi: number | null;
  /** Terisi HANYA untuk baris Shopee — versi `report_benchmark_shopee` (B2). */
  benchmark_versi_shopee: number | null;
  parser_versi: string | null;
  cakupan_riwayat: string | null;
  created_at: string;
}

export interface RisetAwalIsianWire {
  section: string;
  field_key: string;
  sumber: string;
  nilai_teks: string | null;
  nilai_angka: number | null;
  nilai_uang: string | null;
  nilai_usulan: unknown;
  dikonfirmasi: boolean;
}

export interface RisetAwalPlatformWire {
  client_platform_id: number;
  platform: string;
  metode: string;
  store_link: string | null;
}

export interface RisetAwalBaselineWire {
  interview_id: string;
  platforms: RisetAwalPlatformWire[];
  analisa: RisetAwalAnalisaWire[];
  isian: RisetAwalIsianWire[];
  semua_terkonfirmasi: boolean;
}

export function risetAwalBaselineToWire(v: risetAwal.BaselineView): RisetAwalBaselineWire {
  return {
    interview_id: v.interviewId,
    platforms: v.platforms.map((p) => ({
      client_platform_id: p.clientPlatformId,
      platform: p.platform,
      metode: p.metode,
      store_link: p.storeLink,
    })),
    analisa: v.analisa.map((a) => ({
      id: a.id,
      client_platform_id: a.clientPlatformId,
      platform: a.platform,
      metode_baseline: a.metodeBaseline,
      kondisi_toko: a.kondisiToko,
      skor: a.skor,
      benchmark_versi: a.benchmarkVersi,
      benchmark_versi_shopee: a.benchmarkVersiShopee,
      parser_versi: a.parserVersi,
      cakupan_riwayat: a.cakupanRiwayat,
      created_at: a.createdAt,
    })),
    isian: v.isian.map((f) => ({
      section: f.section,
      field_key: f.fieldKey,
      sumber: f.sumber,
      nilai_teks: f.nilaiTeks,
      nilai_angka: f.nilaiAngka,
      nilai_uang: f.nilaiUang,
      nilai_usulan: f.nilaiUsulan ?? null,
      dikonfirmasi: f.dikonfirmasi,
    })),
    semua_terkonfirmasi: v.semuaTerkonfirmasi,
  };
}

// ---------------------------------------------------------------------------
// Client Portal read-model (M15-C2) — the ALLOW-LIST surfaces
//
// These four are the narrowest wire shapes in this file, and that is the point:
// the spec's §4.2 allow-list is a list of FIELDS, so the DTO is where it is
// enforced. Adding a field here is a visibility decision, not a convenience.
// ---------------------------------------------------------------------------
export interface PortalReportRowWire {
  report_id: number;
  platform: string;
  periode_tipe: string;
  periode_mulai: string;
  periode_akhir: string;
  diterbitkan_pada: string | null;
}

export function portalReportRowToWire(r: clientPortal.PortalReportRow): PortalReportRowWire {
  return {
    report_id: r.reportId,
    platform: r.platform,
    periode_tipe: r.periodeTipe,
    periode_mulai: r.periodeMulai,
    periode_akhir: r.periodeAkhir,
    diterbitkan_pada: r.diterbitkanPada,
  };
}

export interface PortalServiceProgressWire {
  nama_layanan: string;
  label: string;
  jumlah_pekerjaan: number;
  jumlah_selesai: number;
}

export function portalServiceProgressToWire(p: clientPortal.PortalServiceProgress): PortalServiceProgressWire {
  return {
    nama_layanan: p.namaLayanan,
    label: p.label,
    jumlah_pekerjaan: p.jumlahPekerjaan,
    jumlah_selesai: p.jumlahSelesai,
  };
}

export interface PortalHealthWire {
  /** Band LABEL only (M15 Rule 4). There is no numeric field and must never be. */
  label: string | null;
  periode_akhir: string | null;
}

export function portalHealthToWire(h: clientPortal.PortalHealthSummary): PortalHealthWire {
  return { label: h.label, periode_akhir: h.periodeAkhir };
}

export interface PortalComplaintAckWire {
  complaint_id: string;
  pesan: string;
}

export function portalComplaintAckToWire(a: clientPortal.PortalComplaintAck): PortalComplaintAckWire {
  return { complaint_id: a.complaintId, pesan: a.pesan };
}

// ===========================================================================
// === ANCHOR WIRE A (M16 tahapan) ===
// ---------------------------------------------------------------------------
// Akun A (stream "Tahapan & Metrik") menulis SELURUH `*ToWire` miliknya di
// bawah baris ini dan TIDAK menyentuh blok B. Dua anchor sengaja dipisah
// supaya dua stream paralel menyisip di titik yang berjauhan dan git me-merge
// keduanya tanpa konflik (docs/handoff/PARALEL_M16_DUA_AKUN.md §4).
//
// Ingat aturan batas camelCase↔snake_case: badan respons wire adalah
// snake_case, dan kunci yang HILANG lebih berbahaya daripada null — kirim
// `null` eksplisit, jangan `omitempty`. Route yang mengirim objek domain
// mentah adalah bug kelas O43: halamannya blank walau route menjawab 200.
// ===========================================================================

/** One `stage_definition` row (PRD §5.1). */
export interface StageDefWire {
  stage_code: string;
  label: string;
  urutan: number;
  sumber: 'stage' | 'status_brief';
  status_dipetakan: string | null;
  gate_pihak: string | null;
  target_hari_kerja: number | null;
}

export function stageDefToWire(d: stage.StageDef): StageDefWire {
  return {
    stage_code: d.stageCode, label: d.label, urutan: d.urutan, sumber: d.sumber,
    status_dipetakan: d.statusDipetakan, gate_pihak: d.gatePihak, target_hari_kerja: d.targetHariKerja,
  };
}

/** One computed checkpoint in a Brief's lead-time timeline (PRD §5.3). */
export interface StageLeadTimeRowWire {
  stage_code: string;
  label: string;
  urutan: number;
  sumber: 'stage' | 'status_brief';
  gate_pihak: string | null;
  masuk_pada: string | null;
  keluar_pada: string | null;
  hari_kerja: number | null;
  target_hari_kerja: number | null;
  status: string;
}

/** The Cek Brief AM decision (PRD §2 Rule 10), if the Brief has been reviewed. */
export interface StageReviewWire {
  /** BRIEF-KEMBALI-SIKLUS — putaran keputusan ini (1 = pertama). */
  putaran: number;
  keputusan: string;
  alasan_kode: string | null;
  catatan: string;
  actor_employee_id: string;
  created_at: string;
}

/** Satu kiriman ulang AM atas brief yang dikembalikan (BRIEF-KEMBALI-SIKLUS). */
export interface StageKirimUlangWire {
  putaran: number;
  catatan: string;
  /** {kolom: {before, after}} — hanya field yang berubah. */
  perubahan: Record<string, { before: unknown; after: unknown }>;
  actor_employee_id: string;
  created_at: string;
}

/** PRD §3 row 2 ("AM kirim → divisi merespons") — universal, independent of the pipeline (see `leadtime.ts`). */
export interface StageIntakeWire {
  masuk_pada: string;
  keluar_pada: string | null;
  hari_kerja: number;
}

/** One valid forward edge out of the Brief's current `production_stage` (LT-60). */
export interface NextStageWire {
  stage_code: string;
  label: string;
}

/** GET /briefs/{id}/stage response (PRD §5.1/§5.3 combined: pipeline state + review decision + full lead-time timeline). */
export interface StageOverviewWire {
  brief_id: string;
  stage_pipeline_code: string | null;
  production_stage: string | null;
  review: StageReviewWire | null;
  /** BRIEF-KEMBALI-SIKLUS — menunggu | diterima | dikembalikan (= HOLD). */
  intake_state: string;
  reviews: StageReviewWire[];
  kirim_ulang: StageKirimUlangWire[];
  stages: StageLeadTimeRowWire[];
  total_hari_kerja: number | null;
  tahap_aktif: string | null;
  intake: StageIntakeWire;
  next_stages: NextStageWire[];
}

function stageReviewToWire(r: stage.ReviewRecord): StageReviewWire {
  return {
    putaran: r.putaran,
    keputusan: r.keputusan,
    alasan_kode: r.alasanKode,
    catatan: r.catatan,
    actor_employee_id: r.actorEmployeeId,
    created_at: r.createdAt.toISOString(),
  };
}

export function stageOverviewToWire(o: stage.StageOverview): StageOverviewWire {
  return {
    brief_id: o.briefId,
    stage_pipeline_code: o.stagePipelineCode,
    production_stage: o.productionStage,
    review: o.review === null ? null : stageReviewToWire(o.review),
    intake_state: o.intakeState,
    reviews: o.reviews.map(stageReviewToWire),
    kirim_ulang: o.kirimUlang.map((k) => ({
      putaran: k.putaran,
      catatan: k.catatan,
      perubahan: k.perubahan,
      actor_employee_id: k.actorEmployeeId,
      created_at: k.createdAt.toISOString(),
    })),
    stages: o.leadTime.stages.map((s) => ({
      stage_code: s.stageCode,
      label: s.label,
      urutan: s.urutan,
      sumber: s.sumber,
      gate_pihak: s.gatePihak,
      masuk_pada: s.masukPada === null ? null : s.masukPada.toISOString(),
      keluar_pada: s.keluarPada === null ? null : s.keluarPada.toISOString(),
      hari_kerja: s.hariKerja,
      target_hari_kerja: s.targetHariKerja,
      status: s.status,
    })),
    total_hari_kerja: o.leadTime.totalHariKerja,
    tahap_aktif: o.leadTime.tahapAktif,
    intake: {
      masuk_pada: o.leadTime.intake.masukPada.toISOString(),
      keluar_pada: o.leadTime.intake.keluarPada === null ? null : o.leadTime.intake.keluarPada.toISOString(),
      hari_kerja: o.leadTime.intake.hariKerja,
    },
    next_stages: o.nextStages.map((n) => ({ stage_code: n.stageCode, label: n.label })),
  };
}

/** Body of POST /briefs/{id}/kirim-ulang (BRIEF-KEMBALI-SIKLUS). Bukan wire respons — sengaja tidak diekspor. */
interface KirimUlangBody {
  catatan?: string;
  title?: string;
  instructions?: string;
  reference_attachments?: string;
  due_date?: string;
  quantity_target?: number;
  priority?: string;
  tanggal_mulai?: string;
  tanggal_akhir?: string;
  budget?: string | null;
}

/** Request body → briefIntake.KirimUlangInput. Kunci absen = field tidak diubah. */
export function toKirimUlangInput(b: KirimUlangBody): briefIntake.KirimUlangInput {
  const perubahan: account.BriefRevisi = {};
  if (b.title !== undefined) perubahan.title = String(b.title);
  if (b.instructions !== undefined) perubahan.instructions = String(b.instructions);
  if (b.reference_attachments !== undefined) perubahan.referenceAttachments = String(b.reference_attachments);
  if (b.due_date !== undefined) perubahan.dueDate = String(b.due_date);
  if (b.quantity_target !== undefined) perubahan.quantityTarget = Number(b.quantity_target);
  if (b.priority !== undefined) perubahan.priority = String(b.priority);
  if (b.tanggal_mulai !== undefined) perubahan.tanggalMulai = String(b.tanggal_mulai ?? '');
  if (b.tanggal_akhir !== undefined) perubahan.tanggalAkhir = String(b.tanggal_akhir ?? '');
  if (b.budget !== undefined) perubahan.budget = b.budget === null ? null : String(b.budget);
  return { catatan: b.catatan ?? '', perubahan };
}

/** Request body → stage.ReviewInput (Cek Brief AM decision, POST /briefs/{id}/stage/review). */
export function toReviewInput(b: { keputusan?: string; alasan_kode?: string; catatan?: string }): stage.ReviewInput {
  return {
    keputusan: (b.keputusan ?? '') as stage.Keputusan, // stage.reviewBrief validates + rejects an unknown value
    alasanKode: b.alasan_kode,
    catatan: b.catatan,
  };
}
// ===========================================================================


// ===========================================================================
// === ANCHOR WIRE B (M16 ads/permintaan) ===
// ---------------------------------------------------------------------------
// Akun B (stream "Divisi & Permintaan") menulis SELURUH `*ToWire` miliknya di
// bawah baris ini dan TIDAK menyentuh blok A. Aturan snake_case / `null`
// eksplisit yang sama berlaku.
// ===========================================================================

/** module16_req.Permintaan (REQ-) — M16 §5.5. */
export interface PermintaanWire {
  id: string;
  jenis: string;
  judul: string;
  deskripsi: string;
  brief_id: string | null;
  service_id: string | null;
  client_id: string;
  cpr_id: string | null;
  diajukan_oleh: string;
  diajukan_divisi: string;
  tujuan_divisi: string;
  tujuan_employee_id: string | null;
  due_date: string;
  status: string;
  diproses_pada: string | null;
  selesai_pada: string | null;
  ditolak_pada: string | null;
  alasan_ditolak: string;
  catatan_proses: string;
  terlambat_berjalan: boolean;
  selesai_terlambat: boolean;
  hari_terlambat: number;
  created_by: string;
  created_at: string;
  // A-2 (Finance #2) — antrean Finance menyebut KLIEN, PENGAJU, dan NOMINAL.
  // Nol omitempty: `''` dan `null` dikirim eksplisit. `nominal` sudah diformat
  // IDR di sini (`Rp. X.XXX.XXX,00`, aturan rumah #7) dan `null` untuk jenis
  // yang bukan Creator Payment Approval — halaman merender `—`, bukan `Rp. 0`,
  // karena nol rupiah dan "tidak ada nominal" bukan hal yang sama.
  toko: string;
  diajukan_oleh_nama: string;
  nominal: string | null;
}

export function permintaanToWire(p: req.Permintaan): PermintaanWire {
  return {
    id: p.id, jenis: p.jenis, judul: p.judul, deskripsi: p.deskripsi,
    brief_id: p.briefId, service_id: p.serviceId, client_id: p.clientId, cpr_id: p.cprId,
    diajukan_oleh: p.diajukanOleh, diajukan_divisi: p.diajukanDivisi,
    tujuan_divisi: p.tujuanDivisi, tujuan_employee_id: p.tujuanEmployeeId,
    due_date: p.dueDate, status: p.status,
    diproses_pada: p.diprosesPada === null ? null : p.diprosesPada.toISOString(),
    selesai_pada: p.selesaiPada === null ? null : p.selesaiPada.toISOString(),
    ditolak_pada: p.ditolakPada === null ? null : p.ditolakPada.toISOString(),
    alasan_ditolak: p.alasanDitolak, catatan_proses: p.catatanProses,
    terlambat_berjalan: p.terlambatBerjalan, selesai_terlambat: p.selesaiTerlambat, hari_terlambat: p.hariTerlambat,
    created_by: p.createdBy, created_at: p.createdAt.toISOString(),
    toko: p.toko, diajukan_oleh_nama: p.diajukanOlehNama,
    nominal: p.nominal === null ? null : idr(p.nominal),
  };
}

/** Request body → PermintaanInput. */
export function toPermintaanInput(b: {
  jenis?: string; judul?: string; deskripsi?: string; brief_id?: string; service_id?: string;
  cpr_id?: string; tujuan_employee_id?: string;
}): req.PermintaanInput {
  return {
    jenis: b.jenis ?? '', judul: b.judul ?? '', deskripsi: b.deskripsi ?? '',
    briefId: b.brief_id ?? '', serviceId: b.service_id ?? '',
    cprId: b.cpr_id ?? '', tujuanEmployeeId: b.tujuan_employee_id ?? '',
  };
}

// --- Kinerja Sales (M0 §7.1) — salesperf.ts. Every field mapped explicitly:
// a route that ever forwards the domain object raw is the O43 class of bug
// (blank page on a 200) — see salesperf.ts's own header. ---

export interface SalesPerfRowWire {
  salesperson_id: string;
  nama: string;
  level_sales: string;
  leads_registered: number;
  leads_scouting: number;
  contacted: number;
  qualified: number;
  non_qualified: number;
  nq_breakdown: Record<string, number>;
  negotiating: number;
  closed_success: number;
  closed_lost: number;
  closing_rate_pct: number | null;
  qualified_rate_pct: number | null;
  avg_deal_cycle_days: number | null;
  effort_follow_up: number;
  effort_visit: number;
  effort_online_meeting: number;
  klien_baru: string;
  klien_perpanjangan: string;
  klien_cross_sell: string;
  klien_count: string;
  /** Paket V (`VOID-KURANGI-CLOSING DIPUTUS`, 2026-09-28) — additive trio, fraction-weighted like `klien_count` above (NOT `SalesReportTotalWire`'s distinct-set trio). `klien` = `klien_count`, kept unrenamed. */
  klien: string;
  klien_void: string;
  /** Refund (2026-12-11) — klien_bersih = klien − klien_void − klien_refund. */
  klien_refund: string;
  klien_bersih: string;
  /** "Total Sales" (pemilik 2026-09-10) — jumlah deal per orang, tidak dibobot. Jangan dijumlahkan ke bawah; total agensi ada di `SalesReportTotalWire.total_deal`. */
  total_deal: number;
  omzet: string;
  omzet_idr: string;
  /** Paket V — additive trio. `omzet`/`omzet_idr` stay exactly Kotor as before. */
  omzet_kotor: string;
  omzet_kotor_idr: string;
  nilai_void: string;
  nilai_void_idr: string;
  /** Refund (2026-12-11) — Nilai Refund Disetujui di bulan disetujui; omzet_bersih = omzet_kotor − nilai_refund. */
  nilai_refund: string;
  nilai_refund_idr: string;
  omzet_bersih: string;
  omzet_bersih_idr: string;
  /** Feedback 27-10 — Kotor dipecah per status rilis Finance (dibobot alokasi); Σ Dirilis + Menunggu = Kotor persis. */
  klien_dirilis: string;
  klien_menunggu_finance: string;
  omzet_dirilis: string;
  omzet_dirilis_idr: string;
  omzet_menunggu_finance: string;
  omzet_menunggu_finance_idr: string;
  komisi_kontrak: string;
  komisi_kontrak_idr: string;
  komisi_diakui: string;
  komisi_diakui_idr: string;
  target_omzet: string | null;
  target_omzet_idr: string | null;
  pencapaian_pct: number | null;
  sisa_target: string | null;
  sisa_target_idr: string | null;
  sisa_per_minggu: string | null;
  sisa_per_minggu_idr: string | null;
  sisa_per_hari: string | null;
  sisa_per_hari_idr: string | null;
  mom_pct: number | null;
}

export function salesPerfRowToWire(r: salesperf.SalesPerfRow): SalesPerfRowWire {
  return {
    salesperson_id: r.salespersonId, nama: r.nama, level_sales: r.levelSales,
    leads_registered: r.leadsRegistered, leads_scouting: r.leadsScouting,
    contacted: r.contacted, qualified: r.qualified, non_qualified: r.nonQualified,
    nq_breakdown: r.nqBreakdown, negotiating: r.negotiating,
    closed_success: r.closedSuccess, closed_lost: r.closedLost,
    closing_rate_pct: r.closingRatePct, qualified_rate_pct: r.qualifiedRatePct,
    avg_deal_cycle_days: r.avgDealCycleDays,
    effort_follow_up: r.effortFollowUp, effort_visit: r.effortVisit, effort_online_meeting: r.effortOnlineMeeting,
    klien_baru: r.klienBaru, klien_perpanjangan: r.klienPerpanjangan, klien_cross_sell: r.klienCrossSell, klien_count: r.klienCount,
    klien: r.klien, klien_void: r.klienVoid, klien_refund: r.klienRefund, klien_bersih: r.klienBersih,
    total_deal: r.totalDeal,
    omzet: r.omzet, omzet_idr: r.omzetIdr,
    omzet_kotor: r.omzetKotor, omzet_kotor_idr: r.omzetKotorIdr,
    nilai_void: r.nilaiVoid, nilai_void_idr: r.nilaiVoidIdr,
    nilai_refund: r.nilaiRefund, nilai_refund_idr: r.nilaiRefundIdr,
    omzet_bersih: r.omzetBersih, omzet_bersih_idr: r.omzetBersihIdr,
    klien_dirilis: r.klienDirilis, klien_menunggu_finance: r.klienMenungguFinance,
    omzet_dirilis: r.omzetDirilis, omzet_dirilis_idr: r.omzetDirilisIdr,
    omzet_menunggu_finance: r.omzetMenungguFinance, omzet_menunggu_finance_idr: r.omzetMenungguFinanceIdr,
    komisi_kontrak: r.komisiKontrak, komisi_kontrak_idr: r.komisiKontrakIdr,
    komisi_diakui: r.komisiDiakui, komisi_diakui_idr: r.komisiDiakuiIdr,
    target_omzet: r.targetOmzet, target_omzet_idr: r.targetOmzetIdr, pencapaian_pct: r.pencapaianPct,
    sisa_target: r.sisaTarget, sisa_target_idr: r.sisaTargetIdr,
    sisa_per_minggu: r.sisaPerMinggu, sisa_per_minggu_idr: r.sisaPerMingguIdr,
    sisa_per_hari: r.sisaPerHari, sisa_per_hari_idr: r.sisaPerHariIdr,
    mom_pct: r.momPct,
  };
}

export interface SalesPerfMonthRowWire extends SalesPerfRowWire {
  period: string;
}

export function salesPerfMonthRowToWire(r: salesperf.SalesPerfMonthRow): SalesPerfMonthRowWire {
  return { ...salesPerfRowToWire(r), period: r.period };
}

export interface LeadSourceRowWire {
  period: string;
  source: string;
  campaign_id: string | null;
  campaign_name: string | null;
  salesperson_id: string | null;
  leads: number;
  qualified: number;
  non_qualified: number;
  closing: number;
  conversion_rate_pct: number | null;
  omzet: string;
  omzet_idr: string;
  nq_breakdown: Record<string, number>;
}

export function leadSourceRowToWire(r: salesperf.LeadSourceRow): LeadSourceRowWire {
  return {
    period: r.period, source: r.source, campaign_id: r.campaignId, campaign_name: r.campaignName,
    salesperson_id: r.salespersonId, leads: r.leads, qualified: r.qualified, non_qualified: r.nonQualified,
    closing: r.closing, conversion_rate_pct: r.conversionRatePct,
    omzet: r.omzet, omzet_idr: r.omzetIdr, nq_breakdown: r.nqBreakdown,
  };
}

// ---------------------------------------------------------------------------
// Adopsi Sistem (pemilik 2026-09-10, Bagian 1) — `adopsi.adopsiReport`.
// ---------------------------------------------------------------------------

export interface AdopsiRowWire {
  period: string;
  employee_id: string;
  nama: string;
  role: string;
  /** Jam pemakaian, 2 desimal. SENGAJA kurang — lihat `adopsi.SESSION_GAP_MINUTES`. */
  jam: string;
  sesi: number;
  page_view: number;
  fitur_dibuka: number;
  fitur_tersedia: number;
  /** `null` saat penyebut 0 — layar render "—", bukan 0% (aturan rumah #7). */
  cakupan_fitur_pct: number | null;
}

export interface AdopsiReportWire {
  rows: AdopsiRowWire[];
  /** "YYYY-MM-DD" baris paling awal, atau null. Layar memakainya untuk menyatakan bahwa bulan sebelum ini kosong karena BELUM ADA PENCATATAN. */
  mulai_tercatat: string | null;
}

export function adopsiRowToWire(r: adopsi.AdopsiRow): AdopsiRowWire {
  return {
    period: r.period, employee_id: r.employeeId, nama: r.nama, role: r.role,
    jam: r.jam, sesi: r.sesi, page_view: r.pageView,
    fitur_dibuka: r.fiturDibuka, fitur_tersedia: r.fiturTersedia,
    cakupan_fitur_pct: r.cakupanFiturPct,
  };
}

export function adopsiReportToWire(r: adopsi.AdopsiReport): AdopsiReportWire {
  return { rows: r.rows.map(adopsiRowToWire), mulai_tercatat: r.mulaiTercatat };
}

// ---------------------------------------------------------------------------
// Laporan Penjualan (pemilik 2026-09-10, Bagian 3) — `salesperf.salesReport`.
// ---------------------------------------------------------------------------

export interface SalesReportRowWire {
  salesperson_id: string;
  nama: string;
  level_sales: string;
  total_deal: number;
  klien_baru: string;
  klien_perpanjangan: string;
  klien_cross_sell: string;
  klien_count: string;
  /** Paket V — additive trio, fraction-weighted (same convention as `SalesPerfRowWire`'s). `klien` = `klien_count`, kept unrenamed. */
  klien: string;
  klien_void: string;
  klien_refund: string;
  klien_bersih: string;
  omzet: string;
  omzet_idr: string;
  /** Paket V — additive trio. `omzet`/`omzet_idr` stay exactly Kotor as before. */
  omzet_kotor: string;
  omzet_kotor_idr: string;
  nilai_void: string;
  nilai_void_idr: string;
  nilai_refund: string;
  nilai_refund_idr: string;
  omzet_bersih: string;
  omzet_bersih_idr: string;
  /** Feedback 27-10 — Kotor dipecah per status rilis Finance (dibobot alokasi); Σ Dirilis + Menunggu = Kotor persis. */
  klien_dirilis: string;
  klien_menunggu_finance: string;
  omzet_dirilis: string;
  omzet_dirilis_idr: string;
  omzet_menunggu_finance: string;
  omzet_menunggu_finance_idr: string;
  komisi_kontrak: string;
  komisi_kontrak_idr: string;
  komisi_diakui: string;
  komisi_diakui_idr: string;
}

export interface SalesReportTotalWire {
  salesperson_count: number;
  /** COUNT(DISTINCT contract) — bukan Σ kolom `total_deal` di atasnya. */
  total_deal: number;
  klien_count: number;
  /** Paket V — DISTINCT-set trio at TOTAL level (not fraction-weighted — see `salesperf.SalesReportTotal`'s own header). */
  klien_void: number;
  klien_refund: number;
  klien_bersih: number;
  omzet: string;
  omzet_idr: string;
  /** Paket V — additive trio at TOTAL level. `omzet`/`omzet_idr` stay exactly Kotor as before. */
  omzet_kotor: string;
  omzet_kotor_idr: string;
  nilai_void: string;
  nilai_void_idr: string;
  nilai_refund: string;
  nilai_refund_idr: string;
  omzet_bersih: string;
  omzet_bersih_idr: string;
  /** Feedback 27-10 — DISTINCT di level TOTAL: klien Menunggu = punya ≥1 deal belum dirilis; klien_dirilis + klien_menunggu_finance = klien_count. */
  klien_dirilis: number;
  klien_menunggu_finance: number;
  omzet_dirilis: string;
  omzet_dirilis_idr: string;
  omzet_menunggu_finance: string;
  omzet_menunggu_finance_idr: string;
  komisi_kontrak: string;
  komisi_kontrak_idr: string;
  komisi_diakui: string;
  komisi_diakui_idr: string;
}

export interface SalesReportServiceRowWire {
  master_service_id: string;
  nama: string;
  jumlah: number;
  nilai: string;
  nilai_idr: string;
}

export interface SalesReportClientPicWire {
  salesperson_id: string;
  nama: string;
  basis_points: number;
}

/** Rekap klien closing (feedback Head of Sales 26-10) — satu baris per deal; Σ `omzet` = `SalesReportTotalWire.omzet`. */
export interface SalesReportClientRowWire {
  transaction_id: string;
  client_id: string;
  nama_klien: string | null;
  sales_pic: SalesReportClientPicWire[];
  jenis: string;
  layanan: string[];
  layanan_void: string[];
  /** Refund (2026-12-11) — layanan deal ini yang di-refund. */
  layanan_refund: string[];
  nilai_deal: string;
  nilai_deal_idr: string;
  omzet: string;
  omzet_idr: string;
  tanggal_closing: string;
  status_rilis: string;
  tanggal_rilis: string | null;
  bulan_semua_void: string | null;
}

export interface SalesReportWire {
  rows: SalesReportRowWire[];
  total: SalesReportTotalWire;
  services: SalesReportServiceRowWire[];
  clients: SalesReportClientRowWire[];
}

export function salesReportRowToWire(r: salesperf.SalesReportRow): SalesReportRowWire {
  return {
    salesperson_id: r.salespersonId, nama: r.nama, level_sales: r.levelSales,
    total_deal: r.totalDeal,
    klien_baru: r.klienBaru, klien_perpanjangan: r.klienPerpanjangan,
    klien_cross_sell: r.klienCrossSell, klien_count: r.klienCount,
    klien: r.klien, klien_void: r.klienVoid, klien_refund: r.klienRefund, klien_bersih: r.klienBersih,
    omzet: r.omzet, omzet_idr: r.omzetIdr,
    omzet_kotor: r.omzetKotor, omzet_kotor_idr: r.omzetKotorIdr,
    nilai_void: r.nilaiVoid, nilai_void_idr: r.nilaiVoidIdr,
    nilai_refund: r.nilaiRefund, nilai_refund_idr: r.nilaiRefundIdr,
    omzet_bersih: r.omzetBersih, omzet_bersih_idr: r.omzetBersihIdr,
    klien_dirilis: r.klienDirilis, klien_menunggu_finance: r.klienMenungguFinance,
    omzet_dirilis: r.omzetDirilis, omzet_dirilis_idr: r.omzetDirilisIdr,
    omzet_menunggu_finance: r.omzetMenungguFinance, omzet_menunggu_finance_idr: r.omzetMenungguFinanceIdr,
    komisi_kontrak: r.komisiKontrak, komisi_kontrak_idr: r.komisiKontrakIdr,
    komisi_diakui: r.komisiDiakui, komisi_diakui_idr: r.komisiDiakuiIdr,
  };
}

export function salesReportToWire(r: salesperf.SalesReport): SalesReportWire {
  return {
    rows: r.rows.map(salesReportRowToWire),
    total: {
      salesperson_count: r.total.salespersonCount,
      total_deal: r.total.totalDeal,
      klien_count: r.total.klienCount,
      klien_void: r.total.klienVoid, klien_refund: r.total.klienRefund, klien_bersih: r.total.klienBersih,
      omzet: r.total.omzet, omzet_idr: r.total.omzetIdr,
      omzet_kotor: r.total.omzetKotor, omzet_kotor_idr: r.total.omzetKotorIdr,
      nilai_void: r.total.nilaiVoid, nilai_void_idr: r.total.nilaiVoidIdr,
      nilai_refund: r.total.nilaiRefund, nilai_refund_idr: r.total.nilaiRefundIdr,
      omzet_bersih: r.total.omzetBersih, omzet_bersih_idr: r.total.omzetBersihIdr,
      klien_dirilis: r.total.klienDirilis, klien_menunggu_finance: r.total.klienMenungguFinance,
      omzet_dirilis: r.total.omzetDirilis, omzet_dirilis_idr: r.total.omzetDirilisIdr,
      omzet_menunggu_finance: r.total.omzetMenungguFinance, omzet_menunggu_finance_idr: r.total.omzetMenungguFinanceIdr,
      komisi_kontrak: r.total.komisiKontrak, komisi_kontrak_idr: r.total.komisiKontrakIdr,
      komisi_diakui: r.total.komisiDiakui, komisi_diakui_idr: r.total.komisiDiakuiIdr,
    },
    services: r.services.map((s) => ({
      master_service_id: s.masterServiceId, nama: s.nama, jumlah: s.jumlah,
      nilai: s.nilai, nilai_idr: s.nilaiIdr,
    })),
    clients: r.clients.map((c) => ({
      transaction_id: c.transactionId, client_id: c.clientId, nama_klien: c.namaKlien,
      sales_pic: c.salesPic.map((p) => ({ salesperson_id: p.salespersonId, nama: p.nama, basis_points: p.basisPoints })),
      jenis: c.jenis, layanan: c.layanan, layanan_void: c.layananVoid, layanan_refund: c.layananRefund,
      nilai_deal: c.nilaiDeal, nilai_deal_idr: c.nilaiDealIdr,
      omzet: c.omzet, omzet_idr: c.omzetIdr,
      tanggal_closing: c.tanggalClosing, status_rilis: c.statusRilis,
      tanggal_rilis: c.tanggalRilis, bulan_semua_void: c.bulanSemuaVoid,
    })),
  };
}

export interface SalesTargetWire {
  salesperson_id: string;
  period_start: string;
  period_kind: string;
  metric_key: string;
  metric_param: string | null;
  metric_param_idr: string | null;
  target_value: string;
  target_value_idr: string | null;
  actual_value: string | null;
  actual_value_idr: string | null;
  achieved_pct: number | null;
  updated_at: string;
  updated_by: string;
}

export function salesTargetToWire(t: salesperf.TargetRow): SalesTargetWire {
  return {
    salesperson_id: t.salespersonId, period_start: t.periodStart, period_kind: t.periodKind,
    metric_key: t.metricKey, metric_param: t.metricParam, metric_param_idr: t.metricParamIdr,
    target_value: t.targetValue, target_value_idr: t.targetValueIdr,
    actual_value: t.actualValue, actual_value_idr: t.actualValueIdr, achieved_pct: t.achievedPct,
    updated_at: t.updatedAt.toISOString(), updated_by: t.updatedBy,
  };
}

/** Request body → SetTargetInput (PUT /sales/targets). */
export function toSetTargetInput(b: {
  salesperson_id?: string; period_start?: string; period_kind?: string;
  metric_key?: string; metric_param?: string; target_value?: string;
}): salesperf.SetTargetInput {
  const periodKind = b.period_kind === 'tahun' ? 'tahun' : b.period_kind === 'kuartal' ? 'kuartal' : 'bulan';
  // metric_key is passed through AS-IS, unvalidated here — an unknown/missing
  // value must surface as `salesperf.ValidationError` from `setTarget`'s own
  // `METRIC_KEYS.includes` check, not be silently coerced to 'omzet' (a wrong
  // silent default is worse than an explicit rejection, CLAUDE.md wire rule).
  return {
    salespersonId: b.salesperson_id ?? '',
    periodStart: b.period_start ?? '',
    periodKind,
    metricKey: (b.metric_key ?? '') as salesperf.MetricKey,
    metricParam: b.metric_param,
    targetValue: b.target_value ?? '',
  };
}

// ---------------------------------------------------------------------------
// Gelombang 3 — MEA SKU Screener (SC-08). snake_case wire; `payload`/
// `sumber_berkas` are opaque jsonb passed through verbatim (no FE consumer
// yet — see skuscreener.ts's route files, same deferred-UI pattern as SH-06).
// Deliberately NOT registered in shape-parity.test.ts's WIRE_TO_FE map: that
// guard is opt-in, and there is nothing in web-internal to check parity
// against until the UI lands.
// ---------------------------------------------------------------------------
export interface ScreeningRunSummaryWire {
  id: string;
  client_id: string;
  jenis: string;
  created_at: string;
  created_by: string;
}

export interface ScreeningRunDetailWire extends ScreeningRunSummaryWire {
  target_roas: number | null;
  cpc_pasar_kategori: number | null;
  faktor_cr_iklan: number | null;
  min_klik_sesudah: number | null;
  payload: unknown;
  sumber_berkas: unknown;
}

export function screeningRunSummaryToWire(r: skuscreener.ScreeningRunSummary): ScreeningRunSummaryWire {
  return { id: r.id, client_id: r.clientId, jenis: r.jenis, created_at: r.createdAt, created_by: r.createdBy };
}
export function screeningRunDetailToWire(d: skuscreener.ScreeningRunDetail): ScreeningRunDetailWire {
  return {
    ...screeningRunSummaryToWire(d),
    target_roas: d.targetRoas, cpc_pasar_kategori: d.cpcPasarKategori, faktor_cr_iklan: d.faktorCrIklan,
    min_klik_sesudah: d.minKlikSesudah, payload: d.payload ?? null, sumber_berkas: d.sumberBerkas ?? null,
  };
}

export interface DecisionLogEntryWire {
  id: string;
  client_id: string;
  screening_id: string | null;
  advertiser_id: string;
  platform: string;
  object_type: string;
  object_name: string;
  momen: string;
  sop_stage: string;
  decision: string;
  metric_key: string;
  metric_value: number;
  metric_target: number;
  status_vs_target: string;
  spend_7d: number | null;
  gmv_7d: number | null;
  roas_result: number | null;
  verdict: string | null;
  reviews_decision_id: string | null;
  premature: boolean;
  notes: string | null;
  created_at: string;
  created_by: string;
}

export function decisionLogEntryToWire(d: skuscreener.DecisionLogEntry): DecisionLogEntryWire {
  return {
    id: d.id, client_id: d.clientId, screening_id: d.screeningId, advertiser_id: d.advertiserId,
    platform: d.platform, object_type: d.objectType, object_name: d.objectName, momen: d.momen,
    sop_stage: d.sopStage, decision: d.decision, metric_key: d.metricKey, metric_value: d.metricValue,
    metric_target: d.metricTarget, status_vs_target: d.statusVsTarget, spend_7d: d.spend7d, gmv_7d: d.gmv7d,
    roas_result: d.roasResult, verdict: d.verdict, reviews_decision_id: d.reviewsDecisionId,
    premature: d.premature, notes: d.notes, created_at: d.createdAt, created_by: d.createdBy,
  };
}

export interface TrackerMetricsWire {
  views: number;
  clicks: number;
  ctr: number;
  cr: number;
  orders: number;
}

export interface TrackerRowWire {
  screening_id: string;
  product_code: string;
  product_name: string;
  client_id: string;
  change_date: string;
  initial_route: string;
  change_type: string;
  metric_evaluated: string;
  before: TrackerMetricsWire;
  after: TrackerMetricsWire | null;
  delta_ctr_pct: number | null;
  delta_cr_pct: number | null;
  delta_metric_pct: number | null;
  verdict: string;
  budget_decision: string | null;
  notes: string | null;
  created_at: string;
  created_by: string;
  updated_at: string;
}

export function trackerRowToWire(t: skuscreener.TrackerRow): TrackerRowWire {
  return {
    screening_id: t.screeningId, product_code: t.productCode, product_name: t.productName, client_id: t.clientId,
    change_date: t.changeDate, initial_route: t.initialRoute, change_type: t.changeType,
    metric_evaluated: t.metricEvaluated, before: t.before, after: t.after,
    delta_ctr_pct: t.deltaCtrPct, delta_cr_pct: t.deltaCrPct, delta_metric_pct: t.deltaMetricPct,
    verdict: t.verdict, budget_decision: t.budgetDecision, notes: t.notes,
    created_at: t.createdAt, created_by: t.createdBy, updated_at: t.updatedAt,
  };
}

// ---------------------------------------------------------------------------
// Gelombang 4 (TikTok Ads Scanner) — `adsscanner_run` wire shapes.
//
// `payload`/`konfigurasi`/`sumber_berkas` cross the boundary as `unknown`, the
// same way `screening_run`'s do: they are engine-shaped jsonb whose interior
// the FE renders generically, and re-declaring 40+ SkuResult fields on the wire
// would create a second, drift-prone copy of a `@cdps/core` type. The FE reads
// them through the engine's own exported types.
// ---------------------------------------------------------------------------
export interface AdsScanRunSummaryWire {
  id: string;
  client_id: string;
  kategori: string;
  mode: string;
  minggu_mulai: string | null;
  benchmark_versi: number;
  created_at: string;
  created_by: string;
}

export interface AdsScanRunDetailWire extends AdsScanRunSummaryWire {
  payload_schema: string;
  konfigurasi: unknown;
  payload: unknown;
  sumber_berkas: unknown;
}

export interface AdsScanPortfolioRowWire extends AdsScanRunSummaryWire {
  client_toko: string | null;
  client_nama_pic: string | null;
  vonis: string | null;
  total_gmv: number | null;
  total_spend: number | null;
  blended_roi: number | null;
  pool_realokasi: number | null;
  sku_total: number | null;
}

export function adsScanRunSummaryToWire(r: adsscanner.AdsScanRunSummary): AdsScanRunSummaryWire {
  return {
    id: r.id,
    client_id: r.clientId,
    kategori: r.kategori,
    mode: r.mode,
    minggu_mulai: r.mingguMulai,
    benchmark_versi: r.benchmarkVersi,
    created_at: r.createdAt,
    created_by: r.createdBy,
  };
}

export function adsScanRunDetailToWire(d: adsscanner.AdsScanRunDetail): AdsScanRunDetailWire {
  return {
    ...adsScanRunSummaryToWire(d),
    payload_schema: d.payloadSchema,
    konfigurasi: d.konfigurasi ?? null,
    payload: d.payload ?? null,
    sumber_berkas: d.sumberBerkas ?? null,
  };
}

export function adsScanPortfolioRowToWire(r: adsscanner.AdsScanPortfolioRow): AdsScanPortfolioRowWire {
  return {
    ...adsScanRunSummaryToWire(r),
    client_toko: r.clientToko,
    client_nama_pic: r.clientNamaPic,
    vonis: r.vonis,
    total_gmv: r.totalGmv,
    total_spend: r.totalSpend,
    blended_roi: r.blendedRoi,
    pool_realokasi: r.poolRealokasi,
    sku_total: r.skuTotal,
  };
}

// ---------------------------------------------------------------------------
// Showcase Klien Terbaik + izin pitch (Gelombang C — C-1/C-2/C-3/C-4/C-5)
//
// `null` EKSPLISIT di mana pun nilainya boleh kosong, tidak pernah kunci yang
// dihilangkan (kelas bug O43: halaman blank walau rute menjawab 200). Anchor-nya
// `web-internal/src/lib/showcase.ts`; shape-parity yang menegakkannya.
// ---------------------------------------------------------------------------
export interface ShowcaseTrenWire {
  awal: number;
  akhir: number;
  delta: number | null;
}

export interface ShowcaseKlienWire {
  client_id: string;
  toko: string;
  kategori: string | null;
  berizin: boolean;
  periode_dinilai: number;
  periode_mulai: string;
  periode_akhir: string;
  platform: string[];
  skor_terakhir: number;
  skor_label_terakhir: string | null;
  tren_skor: ShowcaseTrenWire;
  tren_gmv: ShowcaseTrenWire;
}

export interface ShowcaseTersisihWire {
  client_id: string;
  toko: string;
  alasan: string;
  /**
   * Kalimat Bahasa Indonesia untuk `alasan`, dirakit di server dari
   * `@cdps/core` `ALASAN_KALIMAT` — supaya halaman tidak menyimpan tabel
   * terjemahan kedua yang bisa menyimpang dari ambangnya.
   */
  alasan_kalimat: string;
  periode_berskor: number;
  skor_terakhir: number | null;
}

export interface ShowcaseAmbangWire {
  skor_min: number;
  min_periode: number;
  kalimat: string;
  sumber: string;
}

export interface ShowcaseViewWire {
  klien: ShowcaseKlienWire[];
  tersisih: ShowcaseTersisihWire[];
  ambang: ShowcaseAmbangWire;
  disaring_izin: boolean;
  disembunyikan_tanpa_izin: number;
  total_laporan: number;
  total_klien_ditimbang: number;
}

export interface IzinStatusWire {
  client_id: string;
  berizin: boolean;
  berlaku_sampai: string | null;
  dokumen_catatan: string | null;
  sejak: string | null;
  oleh_siapa: string | null;
  kedaluwarsa: boolean;
}

export interface IzinPeristiwaWire {
  id: number;
  client_id: string;
  aksi: string;
  berlaku_sampai: string | null;
  dokumen_catatan: string | null;
  alasan: string | null;
  created_at: string;
  created_by: string;
}

export interface IzinPanelWire {
  status: IzinStatusWire;
  riwayat: IzinPeristiwaWire[];
}

function showcaseTrenToWire(t: coreShowcase.Tren): ShowcaseTrenWire {
  return { awal: t.awal, akhir: t.akhir, delta: t.delta };
}

export function showcaseViewToWire(v: showcase.ShowcaseView): ShowcaseViewWire {
  return {
    klien: v.klien.map((k) => ({
      client_id: k.clientId,
      toko: k.toko,
      kategori: k.kategori ?? null,
      berizin: k.berizin,
      periode_dinilai: k.periodeDinilai,
      periode_mulai: k.periodeMulai,
      periode_akhir: k.periodeAkhir,
      platform: [...k.platform],
      skor_terakhir: k.skorTerakhir,
      skor_label_terakhir: k.skorLabelTerakhir ?? null,
      tren_skor: showcaseTrenToWire(k.trenSkor),
      tren_gmv: showcaseTrenToWire(k.trenGmv),
    })),
    tersisih: v.tersisih.map((t) => ({
      client_id: t.clientId,
      toko: t.toko,
      alasan: t.alasan,
      alasan_kalimat: coreShowcase.ALASAN_KALIMAT[t.alasan],
      periode_berskor: t.periodeBerskor,
      skor_terakhir: t.skorTerakhir ?? null,
    })),
    ambang: {
      skor_min: v.ambang.skorMin,
      min_periode: v.ambang.minPeriode,
      kalimat: v.ambang.kalimat,
      sumber: v.ambang.sumber,
    },
    disaring_izin: v.disaringIzin,
    disembunyikan_tanpa_izin: v.disembunyikanTanpaIzin,
    total_laporan: v.totalLaporan,
    total_klien_ditimbang: v.totalKlienDitimbang,
  };
}

export function izinStatusToWire(s: showcase.IzinStatus): IzinStatusWire {
  return {
    client_id: s.clientId,
    berizin: s.berizin,
    berlaku_sampai: s.berlakuSampai ?? null,
    dokumen_catatan: s.dokumenCatatan ?? null,
    // `sejak` adalah timestamptz; ISO supaya halaman tak menebak zonanya.
    sejak: s.sejak === null ? null : s.sejak.toISOString(),
    oleh_siapa: s.olehSiapa ?? null,
    kedaluwarsa: s.kedaluwarsa,
  };
}

export function izinPeristiwaToWire(p: showcase.IzinPeristiwa): IzinPeristiwaWire {
  return {
    id: p.id,
    client_id: p.clientId,
    aksi: p.aksi,
    berlaku_sampai: p.berlakuSampai ?? null,
    dokumen_catatan: p.dokumenCatatan ?? null,
    alasan: p.alasan ?? null,
    created_at: p.createdAt.toISOString(),
    created_by: p.createdBy,
  };
}

export function izinPanelToWire(s: showcase.IzinStatus, riwayat: showcase.IzinPeristiwa[]): IzinPanelWire {
  return { status: izinStatusToWire(s), riwayat: riwayat.map(izinPeristiwaToWire) };
}

// ---------------------------------------------------------------------------
// D-3 — kunci tutup buku
// ---------------------------------------------------------------------------

export interface PeriodeWire {
  periode: string;
  status: string;
  versi_terakhir: number;
  dibuka_pada: string | null;
  dibuka_oleh: string | null;
  alasan_buka: string | null;
}

export function periodeToWire(p: tutupbuku.Periode): PeriodeWire {
  return {
    periode: p.periode,
    status: p.status,
    versi_terakhir: p.versiTerakhir,
    dibuka_pada: p.dibukaPada,
    dibuka_oleh: p.dibukaOleh,
    alasan_buka: p.alasanBuka,
  };
}

export interface BarisAngkaWire {
  service_id: string;
  client_id: string;
  nama: string;
  jumlah: string;
  jumlah_idr: string;
  hangus: string;
}

export interface LayananTidakTerhitungWire {
  service_id: string;
  nama: string;
  sebab: string;
}

export interface AngkaPeriodeWire {
  periode: string;
  penghitung: string;
  total_diakui: string;
  total_diakui_idr: string;
  total_hangus: string;
  jumlah_layanan: number;
  baris: BarisAngkaWire[];
  tidak_terhitung: LayananTidakTerhitungWire[];
}

export function angkaPeriodeToWire(a: tutupbuku.AngkaPeriode): AngkaPeriodeWire {
  return {
    periode: a.periode,
    penghitung: a.penghitung,
    total_diakui: a.totalDiakui,
    total_diakui_idr: a.totalDiakuiIdr,
    total_hangus: a.totalHangus,
    jumlah_layanan: a.jumlahLayanan,
    baris: a.baris.map((b) => ({
      service_id: b.serviceId, client_id: b.clientId, nama: b.nama,
      jumlah: b.jumlah, jumlah_idr: b.jumlahIdr, hangus: b.hangus,
    })),
    // Daftar ini SELALU dikirim, termasuk saat kosong. Halaman yang
    // menampilkannya harus bisa membedakan "tidak ada yang terlewat" dari
    // "field-nya tidak ada" — kunci yang HILANG lebih berbahaya daripada
    // array kosong (CLAUDE.md, batas wire).
    tidak_terhitung: a.tidakTerhitung.map((t) => ({
      service_id: t.serviceId, nama: t.nama, sebab: t.sebab,
    })),
  };
}

export interface SnapshotVersiWire {
  periode: string;
  versi: number;
  ditutup_oleh: string;
  ditutup_pada: string;
  penghitung: string;
  angka: AngkaPeriodeWire;
}

export function snapshotVersiToWire(s: tutupbuku.SnapshotVersi): SnapshotVersiWire {
  return {
    periode: s.periode, versi: s.versi, ditutup_oleh: s.ditutupOleh,
    ditutup_pada: s.ditutupPada, penghitung: s.penghitung,
    angka: angkaPeriodeToWire(s.angka),
  };
}

export interface SelisihBarisWire {
  service_id: string;
  nama: string;
  /** null = layanan ini TIDAK ADA di versi tersebut, bukan bernilai nol. */
  sebelum: string | null;
  sesudah: string | null;
  selisih: string;
  selisih_idr: string;
}

export interface SelisihVersiWire {
  periode: string;
  versi_sebelum: number;
  versi_sesudah: number;
  total_sebelum: string;
  total_sesudah: string;
  total_selisih: string;
  total_selisih_idr: string;
  baris: SelisihBarisWire[];
}

export function selisihVersiToWire(s: tutupbuku.SelisihVersi): SelisihVersiWire {
  return {
    periode: s.periode,
    versi_sebelum: s.versiSebelum,
    versi_sesudah: s.versiSesudah,
    total_sebelum: s.totalSebelum,
    total_sesudah: s.totalSesudah,
    total_selisih: s.totalSelisih,
    total_selisih_idr: s.totalSelisihIdr,
    baris: s.baris.map((b) => ({
      service_id: b.serviceId, nama: b.nama,
      sebelum: b.sebelum, sesudah: b.sesudah,
      selisih: b.selisih, selisih_idr: b.selisihIdr,
    })),
  };
}

export interface JurnalKoreksiWire {
  periode_dikoreksi: string;
  periode_catat: string;
  keterangan: string;
  nilai: string | null;
  nilai_idr: string | null;
  dicatat_oleh: string;
  dicatat_pada: string;
}

export function jurnalKoreksiToWire(j: tutupbuku.JurnalKoreksi): JurnalKoreksiWire {
  return {
    periode_dikoreksi: j.periodeDikoreksi,
    periode_catat: j.periodeCatat,
    keterangan: j.keterangan,
    // `nilai` null berarti "catatan tanpa angka", BUKAN nol. Dikirim eksplisit
    // supaya halaman bisa menampilkan bedanya.
    nilai: j.nilai,
    nilai_idr: j.nilaiIdr,
    dicatat_oleh: j.dicatatOleh,
    dicatat_pada: j.dicatatPada,
  };
}

// ---------------------------------------------------------------------------
// M18 — baris SKU Store Operation (`SKU-`).
//
// Kolomnya dikirim DALAM DUA KELOMPOK yang namanya menyebut pemiliknya, bukan
// diratakan jadi satu daftar: halaman yang merendernya harus tahu mana yang
// read-only bagi si pembaca, dan menebaknya dari nama kolom adalah cara aturan
// dua-penulis itu bocor pelan-pelan di FE.
//
// Enam angka turunan (`actual_done`, `leadtime`, `pernah_gagal_upload`, dua
// `achievement_*`, `verdict`) dikirim EKSPLISIT, bukan dihitung ulang halaman.
// Kalau halaman menghitungnya sendiri, "apakah SKU ini on time" punya dua
// implementasi yang berbeda begitu salah satunya lupa bahwa pembandingnya
// kalender WIB — dan yang dilihat pelaksananya bukan yang dihitung laporannya.
//
// Kunci yang HILANG lebih berbahaya daripada `null` (kelas O43): setiap field
// opsional dikirim sebagai `null` eksplisit.
// ---------------------------------------------------------------------------

export interface SkuWire {
  id: string;
  brief_id: string;
  // Kelompok 1 — cakupan + target (AM).
  nama_produk: string;
  link_sku: string | null;
  request_type: string;
  jenis_gambar: string;
  total_req_picture: number;
  expected_done: string | null;
  target_ctr: number | null;
  target_cvr: number | null;
  target_rating: number | null;
  catatan_am: string | null;
  // Kelompok 2 — hasil + dampak (Store Operation).
  assigned_pic: string | null;
  link_output: string | null;
  catatan_ops: string | null;
  ctr_sebelum: number | null;
  cvr_sebelum: number | null;
  rating_sebelum: number | null;
  ctr_sesudah: number | null;
  cvr_sesudah: number | null;
  rating_sesudah: number | null;
  status: string;
  created_at: string;
  created_by: string;
  // Turunan — read-only, tidak pernah disimpan.
  actual_done: string | null;
  leadtime: string | null;
  pernah_gagal_upload: boolean;
  achievement_ctr_pct: number | null;
  achievement_cvr_pct: number | null;
  verdict: string | null;
}

export interface SkuSummaryWire {
  brief_id: string;
  total: number;
  selesai: number;
  dievaluasi: number;
  dinilai_ontime: number;
  ontime: number;
  ontime_pct: number | null;
  pernah_gagal_upload: number;
  gagal_upload_pct: number | null;
}

export function skuToWire(r: storeops.SkuRow): SkuWire {
  return {
    id: r.id,
    brief_id: r.briefId,
    nama_produk: r.namaProduk,
    link_sku: r.linkSku,
    request_type: r.requestType,
    jenis_gambar: r.jenisGambar,
    total_req_picture: r.totalReqPicture,
    expected_done: r.expectedDone,
    target_ctr: r.targetCtr,
    target_cvr: r.targetCvr,
    target_rating: r.targetRating,
    catatan_am: r.catatanAm,
    assigned_pic: r.assignedPic,
    link_output: r.linkOutput,
    catatan_ops: r.catatanOps,
    ctr_sebelum: r.ctrSebelum,
    cvr_sebelum: r.cvrSebelum,
    rating_sebelum: r.ratingSebelum,
    ctr_sesudah: r.ctrSesudah,
    cvr_sesudah: r.cvrSesudah,
    rating_sesudah: r.ratingSesudah,
    status: r.status,
    created_at: r.createdAt.toISOString(),
    created_by: r.createdBy,
    actual_done: r.actualDone,
    leadtime: r.leadtime,
    pernah_gagal_upload: r.pernahGagalUpload,
    achievement_ctr_pct: r.achievementCtrPct,
    achievement_cvr_pct: r.achievementCvrPct,
    verdict: r.verdict,
  };
}

export function skuSummaryToWire(s: storeops.BriefSkuSummary): SkuSummaryWire {
  return {
    brief_id: s.briefId,
    total: s.total,
    selesai: s.selesai,
    dievaluasi: s.dievaluasi,
    dinilai_ontime: s.dinilaiOntime,
    ontime: s.ontime,
    ontime_pct: s.ontimePct,
    pernah_gagal_upload: s.pernahGagalUpload,
    gagal_upload_pct: s.gagalUploadPct,
  };
}

/**
 * Badan permintaan cakupan+target (FE → server). Interface bernama, bukan objek
 * inline, supaya `shape-parity` bisa mengikatnya ke `storeops.ts::SkuScopeInput`
 * — arah berbalik (FE yang mengirim) tapi assertion kesetaraan kuncinya sama,
 * dan itulah yang mencegah rute membaca kunci dengan nama yang tidak pernah
 * dikirim halaman (kelas cacat `no_nego`).
 */
export interface SkuScopeBody {
  nama_produk: string;
  link_sku: string | null;
  request_type: string;
  jenis_gambar: string;
  total_req_picture: number;
  expected_done: string | null;
  target_ctr: number | null;
  target_cvr: number | null;
  target_rating: number | null;
  catatan_am: string | null;
}

export function toSkuScopeInput(b: Partial<SkuScopeBody> & {
  total_req_picture?: number | string;
  target_ctr?: number | string | null;
  target_cvr?: number | string | null;
  target_rating?: number | string | null;
}): storeops.SkuScopeInput {
  // Angka yang datang sebagai string kosong berarti "tidak diisi", bukan 0 —
  // dan 0 pada sebuah target BUKAN hal yang sama dengan tidak punya target
  // (yang pertama membuat % Achievement mustahil, yang kedua membuatnya '—').
  const angka = (v: number | string | null | undefined): number | null => {
    if (v === null || v === undefined) return null;
    if (typeof v === 'string' && v.trim() === '') return null;
    return Number(v);
  };
  return {
    namaProduk: b.nama_produk ?? '',
    linkSku: b.link_sku ?? null,
    requestType: b.request_type ?? '',
    jenisGambar: b.jenis_gambar ?? '',
    totalReqPicture: Number(b.total_req_picture ?? 0),
    expectedDone: b.expected_done ?? null,
    targetCtr: angka(b.target_ctr),
    targetCvr: angka(b.target_cvr),
    targetRating: angka(b.target_rating),
    catatanAm: b.catatan_am ?? null,
  };
}

// ---------------------------------------------------------------------------
// M19 — Creative Daily Ops.
//
// Tiga kolom `date` baru masuk lewat sini (`tanggal`, `tanggal_mulai`,
// `tanggal_selesai`) dan WAJIB dikirim `YYYY-MM-DD`, bukan `.toISOString()` —
// mereka terdaftar di `DATE_BACKED_WIRE_KEYS` (`wire.datecolumns.test.ts`).
// Domainnya sudah mengembalikan string YMD, jadi di sini ia diteruskan apa
// adanya; yang penting adalah TIDAK menyentuhnya dengan `new Date()`.
//
// `waktu_mulai`/`waktu_selesai` adalah kolom `time` PERTAMA di CDPS (nol di 216
// migrasi sebelumnya). Bentuk wire-nya `HH:MM` — dinormalkan di domain, bukan
// di sini, supaya satu-satunya ejaan jam hidup di satu tempat.
// ---------------------------------------------------------------------------

export interface SlotWire {
  id: string;
  tanggal: string;              // YYYY-MM-DD (WIB)
  client_id: string;
  client_name: string;
  studio_code: string;
  studio_nama: string;
  waktu_mulai: string;          // HH:MM
  waktu_selesai: string;        // HH:MM
  assigned_pic: string;
  assigned_pic_nama: string;
  jenis_paket: string | null;
  task_type: string;
  target_qty: number;
  actual_qty: number | null;
  sisa_qty: number | null;
  penyelesaian_pct: number | null;
  notes: string | null;
  /** Instruksi per PIC dari Brief Creative aktif klien ini untuk PIC slot ini (M7). */
  instruksi_pic: SlotInstruksiPicWire[];
  created_by: string;
  created_at: string;
}

export interface SlotInstruksiPicWire {
  brief_id: string;
  brief_title: string;
  instruksi: string | null;
  due_date: string | null;
  due_date_khusus_pic: boolean;
}

export function slotToWire(r: dailyops.SlotRow): SlotWire {
  return {
    id: r.id,
    tanggal: r.tanggal,
    client_id: r.clientId,
    client_name: r.clientName,
    studio_code: r.studioCode,
    studio_nama: r.studioNama,
    waktu_mulai: r.waktuMulai,
    waktu_selesai: r.waktuSelesai,
    assigned_pic: r.assignedPic,
    assigned_pic_nama: r.assignedPicNama,
    jenis_paket: r.jenisPaket,
    task_type: r.taskType,
    target_qty: r.targetQty,
    // Ketiganya dikirim EKSPLISIT walau bisa dihitung ulang di halaman:
    // kalau halaman menghitungnya sendiri, "berapa sisanya" punya dua
    // implementasi yang berbeda begitu salah satunya lupa bahwa `actual_qty`
    // null bukan nol.
    actual_qty: r.actualQty,
    sisa_qty: r.sisaQty,
    penyelesaian_pct: r.penyelesaianPct,
    notes: r.notes,
    instruksi_pic: r.instruksiPic.map((x) => ({
      brief_id: x.briefId,
      brief_title: x.briefTitle,
      instruksi: x.instruksi,
      due_date: x.dueDate,
      due_date_khusus_pic: x.dueDateKhususPic,
    })),
    created_by: r.createdBy,
    created_at: r.createdAt.toISOString(),
  };
}

/**
 * Hasil tulisan yang BISA memperingatkan tapi TETAP tersimpan (D3/D4).
 *
 * `peringatan` SELALU ada sebagai array — kosong kalau bersih, bukan hilang.
 * Kunci yang hilang lebih berbahaya daripada null (kelas O43): halaman yang
 * membaca `res.peringatan.length` akan meledak, bukan menampilkan "tidak ada
 * peringatan".
 */
export interface SlotSaveResultWire {
  slot: SlotWire;
  peringatan: string[];
}

export function slotSaveResultToWire(r: dailyops.SlotSaveResult): SlotSaveResultWire {
  return { slot: slotToWire(r.slot), peringatan: r.peringatan };
}

export interface StudioWire {
  code: string;
  nama: string;
  aktif: boolean;
  cek_konflik: boolean;
  urutan: number;
}

export function studioToWire(s: {
  code: string; nama: string; aktif: boolean; cekKonflik: boolean; urutan: number;
}): StudioWire {
  return {
    code: s.code, nama: s.nama, aktif: s.aktif,
    cek_konflik: s.cekKonflik, urutan: s.urutan,
  };
}

export interface UnavailabilityWire {
  id: number;
  employee_id: string;
  employee_nama: string;
  tanggal_mulai: string;        // YYYY-MM-DD
  tanggal_selesai: string;      // YYYY-MM-DD
  alasan: string;
  catatan: string | null;
  dicatat_oleh: string;
  created_at: string;
}

export function unavailabilityToWire(r: dailyops.UnavailabilityRow): UnavailabilityWire {
  return {
    id: r.id,
    employee_id: r.employeeId,
    employee_nama: r.employeeNama,
    tanggal_mulai: r.tanggalMulai,
    tanggal_selesai: r.tanggalSelesai,
    alasan: r.alasan,
    catatan: r.catatan,
    dicatat_oleh: r.dicatatOleh,
    created_at: r.createdAt.toISOString(),
  };
}

export interface StudioColumnWire {
  code: string;
  nama: string;
  cek_konflik: boolean;
  slots: SlotWire[];
  /**
   * ID slot di kolom ini yang bertumpang dengan saudaranya. Dikirim dari server
   * karena `web-internal` tidak punya `@cdps/core` — menandainya di halaman
   * berarti definisi KEDUA "bertumpang", dan yang kedua akan lupa bahwa
   * perbandingannya setengah terbuka.
   */
  bentrok_ids: string[];
}

export interface DayScheduleWire {
  tanggal: string;
  studios: StudioColumnWire[];
  tidak_tersedia: UnavailabilityWire[];
  total_target: number;
  total_actual: number;
}

export function dayScheduleToWire(d: dailyops.DaySchedule): DayScheduleWire {
  return {
    tanggal: d.tanggal,
    // SELURUH studio aktif, termasuk yang nol slot — kolom kosong itu
    // informasi ("ruangan itu bebas"), bukan hiasan yang boleh dihemat.
    studios: d.studios.map((c) => ({
      code: c.code, nama: c.nama, cek_konflik: c.cekKonflik,
      slots: c.slots.map(slotToWire),
      bentrok_ids: c.bentrokIds,
    })),
    tidak_tersedia: d.tidakTersedia.map(unavailabilityToWire),
    total_target: d.totalTarget,
    total_actual: d.totalActual,
  };
}

export interface PicSameDayWire {
  employee_id: string;
  nama: string;
  jumlah_slot: number;
  slot_ditutup: number;
  total_target: number;
  total_actual: number;
  penyelesaian_pct: number | null;
  slot_fill_pct: number | null;
}

export function picSameDayToWire(r: dailyops.PicSameDayRow): PicSameDayWire {
  return {
    employee_id: r.employeeId,
    nama: r.nama,
    jumlah_slot: r.jumlahSlot,
    slot_ditutup: r.slotDitutup,
    total_target: r.totalTarget,
    total_actual: r.totalActual,
    // `null` (bukan 0) saat penyebutnya nol — halaman merendernya '—'
    // (aturan rumah #7). Mengirim 0 berarti menyatakan "0% tercapai" tentang
    // orang yang datanya belum ada.
    penyelesaian_pct: r.penyelesaianPct,
    slot_fill_pct: r.slotFillPct,
  };
}

export interface SlotBody {
  tanggal: string;
  client_id: string;
  studio_code: string;
  waktu_mulai: string;
  waktu_selesai: string;
  assigned_pic: string;
  jenis_paket: string | null;
  task_type: string;
  target_qty: number;
  notes: string | null;
}

export function toSlotInput(b: Partial<SlotBody> & {
  target_qty?: number | string;
}): dailyops.SlotInput {
  return {
    tanggal: b.tanggal ?? '',
    clientId: b.client_id ?? '',
    studioCode: b.studio_code ?? '',
    waktuMulai: b.waktu_mulai ?? '',
    waktuSelesai: b.waktu_selesai ?? '',
    assignedPic: b.assigned_pic ?? '',
    jenisPaket: b.jenis_paket ?? null,
    taskType: b.task_type ?? '',
    // `Number('')` = 0, yang gagal validasi `> 0` dengan pesan BI-nya —
    // itu memang yang diinginkan untuk field wajib yang tidak diisi.
    targetQty: Number(b.target_qty ?? 0),
    notes: b.notes ?? null,
  };
}

export interface UnavailabilityBody {
  employee_id: string;
  tanggal_mulai: string;
  tanggal_selesai: string;
  alasan: string;
  catatan: string | null;
}

export function toUnavailabilityInput(b: Partial<UnavailabilityBody>): dailyops.UnavailabilityInput {
  return {
    employeeId: b.employee_id ?? '',
    tanggalMulai: b.tanggal_mulai ?? '',
    tanggalSelesai: b.tanggal_selesai ?? '',
    alasan: b.alasan ?? '',
    catatan: b.catatan ?? null,
  };
}

// ---------------------------------------------------------------------------
// M19 separuh SCS — baris pekerjaan `SMO & Content Strategist` (`SCS-`).
//
// `tanggal` adalah kolom `date` dan WAJIB dikirim `YYYY-MM-DD`, bukan
// `.toISOString()` — ia terdaftar di `DATE_BACKED_WIRE_KEYS`
// (`wire.datecolumns.test.ts`). Domainnya sudah mengembalikan string YMD.
//
// ⚠️ `client_id` dan `client_name` DIKIRIM SEBAGAI `null`, bukan dihilangkan.
// Baris "all client" adalah kasus SAH (lihat header `packages/domain/src/scs.ts`),
// dan kunci yang HILANG lebih berbahaya daripada null — kelas O43: halaman
// membaca `row.client_name` dan mendapat `undefined`, lalu merender "undefined"
// alih-alih label "Semua klien".
// ---------------------------------------------------------------------------

export interface ScsKategoriWire {
  kode: string;
  nama: string;
  is_standing: boolean;
  sla_jam: number | null;
  aktif: boolean;
  urutan: number;
}

export function scsKategoriToWire(k: scs.KategoriRow): ScsKategoriWire {
  return {
    kode: k.kode,
    nama: k.nama,
    is_standing: k.isStanding,
    sla_jam: k.slaJam,
    aktif: k.aktif,
    urutan: k.urutan,
  };
}

export interface ScsTaskWire {
  id: string;
  tanggal: string;              // YYYY-MM-DD (WIB)
  kategori_kode: string;
  kategori_nama: string;
  kategori_is_standing: boolean;
  // null = Sub Type tidak relevan untuk baris ini (posting-ops) — SAH, bukan
  // hilang. Dikirim eksplisit `null`, tidak di-omit (kelas O43).
  sub_type: string | null;
  judul: string;
  client_id: string | null;     // null = baris "all client" — SAH, bukan hilang
  client_name: string | null;
  mendukung_divisi: string | null;
  assigned_pic: string;
  assigned_pic_nama: string;
  target_qty: number;
  status: string;
  link_hasil: string;
  catatan: string;
  created_by: string;
  created_at: string;
}

export function scsTaskToWire(r: scs.ScsTaskRow): ScsTaskWire {
  return {
    id: r.id,
    tanggal: r.tanggal,
    kategori_kode: r.kategoriKode,
    kategori_nama: r.kategoriNama,
    // Dikirim eksplisit walau bisa dicari dari daftar Kategori: ia yang
    // menentukan apakah halaman menampilkan Speed Score atau 'N/A', dan sebuah
    // pencarian di halaman akan gagal diam-diam untuk Kategori yang sudah
    // dinonaktifkan (yang tidak ikut di daftar picker).
    kategori_is_standing: r.kategoriIsStanding,
    sub_type: r.subType,
    judul: r.judul,
    client_id: r.clientId,
    client_name: r.clientName,
    mendukung_divisi: r.mendukungDivisi,
    assigned_pic: r.assignedPic,
    assigned_pic_nama: r.assignedPicNama,
    target_qty: r.targetQty,
    status: r.status,
    link_hasil: r.linkHasil,
    catatan: r.catatan,
    created_by: r.createdBy,
    created_at: r.createdAt.toISOString(),
  };
}

export interface ScsMetricsWire {
  id: string;
  status: string;
  turnaround_hours: number | null;
  speed_score_pct: number | null;
  /** 'N/A' untuk Kategori standing — bukan '0%'. */
  speed_score_display: string;
  revision_count: number;
}

export function scsMetricsToWire(m: scs.ScsTaskMetrics): ScsMetricsWire {
  return {
    id: m.id,
    status: m.status,
    turnaround_hours: m.turnaroundHours,
    speed_score_pct: m.speedScorePct,
    speed_score_display: m.speedScoreDisplay,
    revision_count: m.revisionCount,
  };
}

export interface ScsPicSummaryWire {
  employee_id: string;
  nama: string;
  deliverable_selesai: number;
  deliverable_qty: number;
  standing_selesai: number;
  belum_selesai: number;
  total_baris: number;
}

export function scsPicSummaryToWire(r: scs.ScsPicSummaryRow): ScsPicSummaryWire {
  return {
    employee_id: r.employeeId,
    nama: r.nama,
    deliverable_selesai: r.deliverableSelesai,
    deliverable_qty: r.deliverableQty,
    standing_selesai: r.standingSelesai,
    belum_selesai: r.belumSelesai,
    total_baris: r.totalBaris,
  };
}

export interface ScsTaskBody {
  tanggal: string;
  kategori_kode: string;
  sub_type: string | null;
  judul: string;
  client_id: string | null;
  mendukung_divisi: string | null;
  assigned_pic: string;
  target_qty: number;
  catatan: string | null;
}

export function toScsTaskInput(
  b: Omit<Partial<ScsTaskBody>, 'target_qty'> & { target_qty?: number | string },
): scs.ScsTaskInput {
  return {
    tanggal: b.tanggal ?? '',
    kategoriKode: b.kategori_kode ?? '',
    // `?? null`, BUKAN `?? ''`: Sub Type yang tidak dikirim berarti "tidak
    // relevan untuk baris ini", yang di modul ini adalah jawaban yang sah.
    subType: b.sub_type ?? null,
    judul: b.judul ?? '',
    // `?? null` dan BUKAN `?? ''`: kunci yang tidak dikirim sama sekali berarti
    // "tidak ada klien", yang di modul ini adalah jawaban yang sah.
    clientId: b.client_id ?? null,
    mendukungDivisi: b.mendukung_divisi ?? null,
    assignedPic: b.assigned_pic ?? '',
    // `Number('')` = 0, yang gagal validasi `> 0` dengan pesan BI-nya — itu
    // memang yang diinginkan untuk field wajib yang tidak diisi.
    targetQty: Number(b.target_qty ?? 0),
    catatan: b.catatan ?? null,
  };
}

export interface ScsKategoriBody {
  kode: string;
  nama: string;
  is_standing: boolean;
  sla_jam: number | null;
  aktif: boolean;
  urutan: number;
}

export function toScsKategoriInput(
  b: Omit<Partial<ScsKategoriBody>, 'sla_jam' | 'urutan'> & {
    sla_jam?: number | string | null;
    urutan?: number | string;
  },
): scs.KategoriInput {
  // `sla_jam` yang tidak dikirim BERBEDA artinya dari `sla_jam: 0`: yang
  // pertama berarti "tidak di-SLA-kan" (Speed Score N/A), yang kedua omong
  // kosong aritmetik yang ditolak validator. Karena itu `null` dipertahankan
  // apa adanya alih-alih di-`Number()`-kan.
  const sla = b.sla_jam ?? null;
  return {
    kode: b.kode ?? '',
    nama: b.nama ?? '',
    isStanding: b.is_standing === true,
    slaJam: sla === null || sla === '' ? null : Number(sla),
    aktif: b.aktif !== false,
    urutan: Number(b.urutan ?? 0),
  };
}

// ---------------------------------------------------------------------------
// Bridge MSDPS→CDPS Fase 1 — web-internal/src/lib/bridge.ts is the FE home.
// ---------------------------------------------------------------------------

/** bridge.BridgeMerchant as web-internal's `BridgeMerchant` expects it. */
export interface BridgeMerchantWire {
  external_id: string;
  nama: string;
  kota: string;
  kategori_poi: string;
  pic_nama: string;
  pic_whatsapp: string | null;
  tanggal_mulai_kontrak: string;
  tanggal_akhir_kontrak: string;
  gmv_baseline: string | null;
  target_gmv: string | null;
  link_toko: string | null;
  kategori: string | null;
}

/** bridge.BridgeAttestation as web-internal's `BridgeAttestation` expects it. */
export interface BridgeAttestationWire {
  external_trx_ref: string;
  bentuk_kerjasama: string;
  nilai: string | null;
  diverifikasi_pada: string;
  diverifikasi_oleh_external: string | null;
}

/** bridge.BridgePayloadLine as web-internal's `BridgeLine` expects it. */
export interface BridgeLineWire {
  jenis: string;
  qty: number | null;
  catatan: string | null;
  alasan_non_roster: string | null;
  nilai_cross_charge: string | null;
}

/** bridge.BridgeOrderPayloadV1 as web-internal's `BridgeOrderPayload` expects it. */
export interface BridgeOrderPayloadWire {
  payload_versi: number;
  deal_code: string;
  bd_identitas: string;
  merchant: BridgeMerchantWire;
  attestation: BridgeAttestationWire;
  lines: BridgeLineWire[];
}

function bridgePayloadToWire(p: bridge.BridgeOrderPayloadV1): BridgeOrderPayloadWire {
  return {
    payload_versi: p.payloadVersi,
    deal_code: p.dealCode,
    bd_identitas: p.bdIdentitas,
    merchant: {
      external_id: p.merchant.externalId,
      nama: p.merchant.nama,
      kota: p.merchant.kota,
      kategori_poi: p.merchant.kategoriPoi,
      pic_nama: p.merchant.picNama,
      pic_whatsapp: p.merchant.picWhatsapp,
      tanggal_mulai_kontrak: p.merchant.tanggalMulaiKontrak,
      tanggal_akhir_kontrak: p.merchant.tanggalAkhirKontrak,
      gmv_baseline: p.merchant.gmvBaseline,
      target_gmv: p.merchant.targetGmv,
      link_toko: p.merchant.linkToko,
      kategori: p.merchant.kategori,
    },
    attestation: {
      external_trx_ref: p.attestation.externalTrxRef,
      bentuk_kerjasama: p.attestation.bentukKerjasama,
      nilai: p.attestation.nilai,
      diverifikasi_pada: p.attestation.diverifikasiPada,
      diverifikasi_oleh_external: p.attestation.diverifikasiOlehExternal,
    },
    lines: p.lines.map((l) => ({
      jenis: l.jenis,
      qty: l.qty,
      catatan: l.catatan,
      alasan_non_roster: l.alasanNonRoster,
      nilai_cross_charge: l.nilaiCrossCharge,
    })),
  };
}

/** bridge.BridgeOrderSummary as web-internal's `BridgeOrderSummary` expects it. */
export interface BridgeOrderSummaryWire {
  id: string;
  sumber: string;
  external_deal_code: string;
  status: string;
  diterima_pada: string;
  client_id: string | null;
  ditolak_alasan: string | null;
  diputus_oleh: string | null;
  diputus_pada: string | null;
  /** Turunan read-only dari lines[].catatan (MSDPS 0377) — null bila tak ada info. */
  pembayaran: BridgeRingkasanPembayaranWire | null;
}

/** bridge.RingkasanPembayaran as web-internal's `BridgeRingkasanPembayaran` expects it. */
export interface BridgeRingkasanPembayaranWire {
  status: string;
  persen: string;
  dibayar: string | null;
  total: string | null;
  teks: string;
}

export function bridgeOrderSummaryToWire(o: bridge.BridgeOrderSummary): BridgeOrderSummaryWire {
  return {
    id: o.id,
    sumber: o.sumber,
    external_deal_code: o.externalDealCode,
    status: o.status,
    diterima_pada: o.diterimaPada,
    client_id: o.clientId,
    ditolak_alasan: o.ditolakAlasan,
    diputus_oleh: o.diputusOleh,
    diputus_pada: o.diputusPada,
    pembayaran:
      o.pembayaran === null
        ? null
        : {
            status: o.pembayaran.status,
            persen: o.pembayaran.persen,
            dibayar: o.pembayaran.dibayar,
            total: o.pembayaran.total,
            teks: o.pembayaran.teks,
          },
  };
}

/** bridge.KlienBelumLunas as web-internal's `KlienBelumLunas` expects it (BRIDGE-DP). */
export interface KlienBelumLunasWire {
  client_id: string;
  toko: string;
  kota: string;
  external_deal_code: string;
  nilai: string | null;
  persen_terbayar: string;
  nominal_terbayar: string | null;
  diverifikasi_pada: string;
  diterima_pada: string;
}

export function klienBelumLunasToWire(k: bridge.KlienBelumLunas): KlienBelumLunasWire {
  return {
    client_id: k.clientId,
    toko: k.toko,
    kota: k.kota,
    external_deal_code: k.externalDealCode,
    nilai: k.nilai,
    persen_terbayar: k.persenTerbayar,
    nominal_terbayar: k.nominalTerbayar,
    diverifikasi_pada: k.diverifikasiPada,
    diterima_pada: k.diterimaPada,
  };
}

/** bridge.LayananBridge as web-internal's `LayananBridge` expects it (BRIDGE-LIVESTREAM). */
export interface LayananBridgeWire {
  service_id: string;
  name: string;
  status: string;
  link_drive: string | null;
}

export function layananBridgeToWire(v: bridge.LayananBridge): LayananBridgeWire {
  return { service_id: v.serviceId, name: v.name, status: v.status, link_drive: v.linkDrive };
}

/** bridge.RincianBaris as web-internal's `RincianBaris` expects it. */
export interface RincianBarisWire {
  jenis: string;
  qty: number | null;
  catatan: string | null;
  alasan_non_roster: string | null;
}

/** bridge.RincianOrder as web-internal's `RincianOrder` expects it. */
export interface RincianOrderWire {
  order_id: string;
  deal_code: string;
  diputus_pada: string | null;
  pembayaran: BridgeRingkasanPembayaranWire | null;
  lines: RincianBarisWire[];
}

/** bridge.RincianOrderKlien as web-internal's `RincianOrderKlien` expects it. */
export interface RincianOrderKlienWire {
  orders: RincianOrderWire[];
  services: LayananBridgeWire[];
}

export function rincianOrderKlienToWire(r: bridge.RincianOrderKlien): RincianOrderKlienWire {
  return {
    orders: r.orders.map((o) => ({
      order_id: o.orderId,
      deal_code: o.dealCode,
      diputus_pada: o.diputusPada,
      pembayaran: o.pembayaran === null ? null : { ...o.pembayaran },
      lines: o.lines.map((l) => ({
        jenis: l.jenis,
        qty: l.qty,
        catatan: l.catatan,
        alasan_non_roster: l.alasanNonRoster,
      })),
    })),
    services: r.services.map(layananBridgeToWire),
  };
}

/** bridge.BridgeOrderDetail as web-internal's `BridgeOrderDetail` expects it. */
export interface BridgeOrderDetailWire extends BridgeOrderSummaryWire {
  payload_versi: number;
  payload: BridgeOrderPayloadWire;
}

export function bridgeOrderDetailToWire(o: bridge.BridgeOrderDetail): BridgeOrderDetailWire {
  return {
    ...bridgeOrderSummaryToWire(o),
    payload_versi: o.payloadVersi,
    payload: bridgePayloadToWire(o.payload),
  };
}

/** bridge.BridgeCandidate as web-internal's `BridgeCandidate` expects it. */
export interface BridgeCandidateWire {
  client_id: string;
  toko: string;
  kota: string;
  confidence: string;
}

export function bridgeCandidateToWire(c: bridge.BridgeCandidate): BridgeCandidateWire {
  return { client_id: c.clientId, toko: c.toko, kota: c.kota, confidence: c.confidence };
}

/** bridge.ExternalServiceMap as web-internal's `ExternalServiceMap` expects it. */
export interface ExternalServiceMapWire {
  id: number;
  sumber: string;
  external_service_type: string;
  master_service_id: string;
  aktif: boolean;
}

export function externalServiceMapToWire(m: bridge.ExternalServiceMap): ExternalServiceMapWire {
  return {
    id: m.id,
    sumber: m.sumber,
    external_service_type: m.externalServiceType,
    master_service_id: m.masterServiceId,
    aktif: m.aktif,
  };
}

// ===========================================================================
// PDT (Pusat Data Toko) — G1-09 pratinjau deteksi batch (Flow A langkah 2-5,
// SEBELUM disimpan) + G1-09-BODY-BESAR (siapkan unggah, mendahului langkah
// 2). `pdt.previewUploadBatch` nol tulis DB — belum ada baris
// `pdt_upload_batch`/`pdt_file` untuk dipetakan; wire di bawah HANYA membawa
// hasil pratinjau + URL unggah. Sub-langkah commit (menulis batch sungguhan)
// menyusul di sesi berikutnya, dengan wire-nya sendiri.
// ===========================================================================

/** Satu baris tabel hasil deteksi (PRD Flow A langkah 3) — status TAMPILAN, bukan `pdt_file.parse_status` DB (dua status tambahan di sini belum berhak jadi baris DB). */
export interface PdtPreviewBerkasWire {
  nama: string;
  modul_kode: string | null;
  modul_nama: string | null;
  ambiguous: boolean;
  matches: string[];
  baris_header: number | null;
  kolom_dipanen: number;
  kolom_baru: string[];
  status: string; // 'ok' | 'sebagian' | 'perlu_pilih_modul' | 'gagal' | 'ditolak_pagar'
  pesan: string | null;
  sha256: string | null;
  bytes: number | null;
}

/** `usulan` terisi hanya saat `status==='usulkan_ikat'`; `pesan` hanya saat `'tolak'`/`'tidak_dapat_divalidasi'`; `peringatan` hanya saat `'cocok'` non-blocking (TikTok, 2026-12-11) — kunci lain SELALU ada (null), bukan hilang (aturan rumah #4/O43). */
export interface PdtPreviewIdentitasWire {
  status: string; // 'cocok' | 'usulkan_ikat' | 'tolak' | 'tidak_dapat_divalidasi'
  usulan: string | null;
  pesan: string | null;
  peringatan: string | null;
}

/** Pasangan berkas rekonsiliasi yang belum ikut/gagal diparse (2026-12-11). */
export interface PdtBerkasKurangWire {
  modul_kode: string;
  modul_nama: string;
  pesan: string;
}

function pdtBerkasKurangToWire(b: readonly pdt.PdtBerkasKurang[]): PdtBerkasKurangWire[] {
  return b.map((x) => ({ modul_kode: x.modulKode, modul_nama: x.modulNama, pesan: x.pesan }));
}

/** PDT-UPLOAD-PERBAIKAN — apa yang salah + apa yang harus diperbaiki (`pdt.susunPerbaikan`). */
export interface PdtPerbaikanWire {
  kode: string;
  berkas: string | null;
  modul_kode: string | null;
  judul: string;
  masalah: string;
  perbaikan: string;
  menghalangi: boolean;
  pihak: string; // 'pengunggah' | 'lead_account' | 'tim_teknis'
}

function pdtPerbaikanToWire(p: readonly pdtCore.PdtPerbaikan[]): PdtPerbaikanWire[] {
  return p.map((x) => ({
    kode: x.kode, berkas: x.berkas, modul_kode: x.modulKode, judul: x.judul,
    masalah: x.masalah, perbaikan: x.perbaikan, menghalangi: x.menghalangi, pihak: x.pihak,
  }));
}

export interface PdtPreviewPeriodeWire {
  status: string; // 'ok' | 'tolak'
  mulai: string | null;
  selesai: string | null;
  pesan: string | null;
}

export interface PdtModuleOptionWire {
  kode: string;
  nama_tampilan: string;
}

export interface PdtPreviewBatchWire {
  client_platform_id: number;
  platform: string;
  berkas: PdtPreviewBerkasWire[];
  identitas: PdtPreviewIdentitasWire;
  /** `null` HANYA bila nol berkas ber-status 'ok' sama sekali — beda dari `{status:'tolak'}` (ada berkas 'ok', tapi tak satu pun membawa periode terbaca). */
  periode: PdtPreviewPeriodeWire | null;
  module_options: PdtModuleOptionWire[];
  berkas_kurang: PdtBerkasKurangWire[];
  perbaikan: PdtPerbaikanWire[];
}

function pdtPreviewIdentitasToWire(i: pdt.PdtPreviewIdentitas): PdtPreviewIdentitasWire {
  return {
    status: i.status,
    usulan: i.status === 'usulkan_ikat' ? i.usulan : null,
    pesan: i.status === 'tolak' || i.status === 'tidak_dapat_divalidasi' ? i.pesan : null,
    peringatan: i.status === 'cocok' ? (i.peringatan ?? null) : null,
  };
}

function pdtPreviewPeriodeToWire(p: pdtCore.PdtPeriodeBatchHasil | null): PdtPreviewPeriodeWire | null {
  if (!p) return null;
  if (p.status === 'ok') return { status: 'ok', mulai: p.mulai, selesai: p.selesai, pesan: null };
  return { status: 'tolak', mulai: null, selesai: null, pesan: p.pesan };
}

export function pdtPreviewBatchToWire(h: pdt.PdtPreviewBatchHasil): PdtPreviewBatchWire {
  return {
    client_platform_id: h.clientPlatformId,
    platform: h.platform,
    berkas: h.berkas.map((b) => ({
      nama: b.nama,
      modul_kode: b.modulKode,
      modul_nama: b.modulNama,
      ambiguous: b.ambiguous,
      matches: [...b.matches],
      baris_header: b.barisHeader,
      kolom_dipanen: b.kolomDipanen,
      kolom_baru: [...b.kolomBaru],
      status: b.status,
      pesan: b.pesan,
      sha256: b.sha256,
      bytes: b.bytes,
    })),
    identitas: pdtPreviewIdentitasToWire(h.identitas),
    periode: pdtPreviewPeriodeToWire(h.periode),
    module_options: h.moduleOptions.map((m) => ({ kode: m.kode, nama_tampilan: m.namaTampilan })),
    berkas_kurang: pdtBerkasKurangToWire(h.berkasKurang),
    perbaikan: pdtPerbaikanToWire(h.perbaikan),
  };
}

/** G1-09-BODY-BESAR — mendahului Flow A langkah 2 (`POST /account/pdt/batches/upload-url`). */
export interface PdtUploadUrlWire {
  client_platform_id: number;
  /** Path OBJEK staging di bucket privat `pdt-raw` — dikirim balik APA ADANYA ke `POST .../preview` setelah browser PUT selesai. */
  storage_path: string;
  /** URL absolut siap-PUT (token sudah tersemat di query string) — browser meng-unggah ZIP LANGSUNG ke sini, bukan lewat route ini. */
  upload_url: string;
}

export function pdtUploadUrlToWire(h: pdt.PdtSiapkanUploadHasil, uploadUrl: string): PdtUploadUrlWire {
  return { client_platform_id: h.clientPlatformId, storage_path: h.stagingPath, upload_url: uploadUrl };
}

// ===========================================================================
// G1-09 sub-langkah 2a+2b-i — commit (Flow A langkah 6 sisi batch/berkas +
// langkah 7 rekonsiliasi Shopee + langkah 9 error path). `POST
// /account/pdt/batches` (`pdt.commitUploadBatch`) — beda dari pratinjau:
// baris `pdt_upload_batch`/`pdt_file` SUNGGUHAN sudah tertulis saat wire ini
// dibentuk, dan `status` SEKARANG bisa `'verified'` (rekonsiliasi Shopee,
// Rule 13-16, basis Siap Dikirim, GMV saja — lihat docs/DECISIONS.md
// G1-07-PERSKU-PESANAN). Baris fakta tertipe (Flow A langkah 8) + TikTok
// (G1-07-TIKTOK-REKONSILIASI, Open) menyusul sub-langkah 2b-ii.
// ===========================================================================

/** Satu baris `pdt_file` yang baru ditulis — sama seperti `PdtPreviewBerkasWire` + `deteksi_oleh` (kolom DB yang tidak ada gunanya sebelum baris ini benar-benar ditulis). */
export interface PdtCommitBerkasWire extends PdtPreviewBerkasWire {
  deteksi_oleh: string; // 'tanda_tangan' | 'override_am'
}

export interface PdtCommitBatchWire {
  batch_id: number;
  client_platform_id: number;
  platform: string;
  status: string; // 'parsing' | 'identitas_belum_terikat' | 'verified' | 'ditolak' | 'digantikan'
  alasan_ditolak: string | null;
  /** `null` bila rekonsiliasi (Rule 13-16) belum/tidak dijalankan — lihat `status`, bukan berarti 0%. */
  reconcile_delta_pct: number | null;
  periode_mulai: string;
  periode_selesai: string;
  berkas: PdtCommitBerkasWire[];
  identitas: PdtPreviewIdentitasWire;
  /** G1-12 (Rule 36) — batch `verified` LAMA yang baru saja digantikan oleh commit ini, `null` bila bukan supersede. */
  menggantikan_batch_id: number | null;
  berkas_kurang: PdtBerkasKurangWire[];
  perbaikan: PdtPerbaikanWire[];
}

export function pdtCommitBatchToWire(h: pdt.PdtCommitPersiapan): PdtCommitBatchWire {
  return {
    // `PdtCommitPersiapan.batchId` bawaannya bigint DARI `insert ... returning id` — driver
    // mengembalikannya sebagai STRING (pencegahan presisi, pola sama `listRiwayatBatchPdt`,
    // `docs/DECISIONS.md` "G1-09 sub-langkah 3"). Nol konversi di sini berarti klien menerima
    // JSON STRING pada kunci yang tipenya `number` — ditemukan lewat tes route
    // `konfirmasi-identitas` (G1-09-KONFIRMASI-IDENTITAS) yang mengirim `batch_id` balik ke
    // server: `typeof === 'number'` di sana menolaknya. `Number(...)` di sini adalah tempat
    // yang benar untuk menutupnya — wire.ts satu-satunya penerjemah (aturan rumah).
    batch_id: Number(h.batchId),
    client_platform_id: h.clientPlatformId,
    platform: h.platform,
    status: h.status,
    alasan_ditolak: h.alasanDitolak,
    reconcile_delta_pct: h.reconcileDeltaPct,
    periode_mulai: h.periodeMulai,
    periode_selesai: h.periodeSelesai,
    berkas: h.berkas.map((b) => ({
      nama: b.nama,
      modul_kode: b.modulKode,
      modul_nama: b.modulNama,
      ambiguous: b.ambiguous,
      matches: [...b.matches],
      baris_header: b.barisHeader,
      kolom_dipanen: b.kolomDipanen,
      kolom_baru: [...b.kolomBaru],
      status: b.status,
      pesan: b.pesan,
      sha256: b.sha256,
      bytes: b.bytes,
      deteksi_oleh: b.deteksiOleh,
    })),
    identitas: pdtPreviewIdentitasToWire(h.identitas),
    menggantikan_batch_id: h.menggantikanBatchId,
    berkas_kurang: pdtBerkasKurangToWire(h.berkasKurang),
    perbaikan: pdtPerbaikanToWire(h.perbaikan),
  };
}

// G1-09-KONFIRMASI-IDENTITAS — POST /account/pdt/batches/konfirmasi-identitas
// (Rule 2/4, AM mengonfirmasi SEKALI usulan identitas). `status_setelah_reparse`
// `null` berarti reparse langsung belum/tidak berhasil dijalankan (paket sudah
// dipurge, atau gagal server-side) — identitas TETAP terikat baik pun (langkah
// itu sudah commit sebelum reparse dicoba); batch akan diambil tick reparse
// harian berikutnya.
export interface PdtKonfirmasiIdentitasWire {
  batch_id: number;
  client_platform_id: number;
  platform: string;
  nilai_diikat: string;
  status_setelah_reparse: string | null;
}

export function pdtKonfirmasiIdentitasToWire(h: pdt.PdtKonfirmasiIdentitasHasil, statusSetelahReparse: string | null): PdtKonfirmasiIdentitasWire {
  return {
    batch_id: h.batchId,
    client_platform_id: h.clientPlatformId,
    platform: h.platform,
    nilai_diikat: h.nilaiDiikat,
    status_setelah_reparse: statusSetelahReparse,
  };
}

// G1-09 sub-langkah 3 — GET /account/pdt/batches (riwayat, bullet 4: status
// paket). Bentuk RINGKAS (bukan `PdtCommitBatchWire` — nol `berkas`/`identitas`
// per baris, daftar ini untuk "toko ini punya batch apa saja", bukan detail
// per berkas satu batch).
export interface PdtBatchRingkasWire {
  id: number;
  client_platform_id: number;
  platform: string;
  status: string; // 'parsing' | 'identitas_belum_terikat' | 'verified' | 'ditolak' | 'digantikan'
  alasan_ditolak: string | null;
  reconcile_delta_pct: number | null;
  periode_mulai: string;
  periode_selesai: string;
  dibuat_pada: string;
  dibuat_oleh: string;
  paket_status: string; // 'tersedia' | 'kedaluwarsa' | 'legal_hold'
  retensi_sampai: string | null;
  /** G1-12 (Rule 36) — batch LAMA yang baris ini gantikan, `null` bila bukan hasil supersede. */
  menggantikan_batch_id: number | null;
  /** Batch TikTok ditolak karena identitas: usulan ID Kreator + `akun_konten_toko` tersimpan sekarang (koreksi Lead Account/Director). `null` selain itu. */
  koreksi_identitas: { usulan: string; akun_konten_toko: string[] } | null;
  /** Rentang fakta harian yang MASIH milik batch ini; `null` = nol fakta harian. */
  fakta_harian_mulai: string | null;
  fakta_harian_selesai: string | null;
  perbaikan: PdtPerbaikanWire[];
}

export function pdtBatchRingkasToWire(b: pdt.PdtBatchRingkas): PdtBatchRingkasWire {
  return {
    id: b.id,
    client_platform_id: b.clientPlatformId,
    platform: b.platform,
    status: b.status,
    alasan_ditolak: b.alasanDitolak,
    reconcile_delta_pct: b.reconcileDeltaPct,
    periode_mulai: b.periodeMulai,
    periode_selesai: b.periodeSelesai,
    dibuat_pada: b.dibuatPada,
    dibuat_oleh: b.dibuatOleh,
    paket_status: b.paketStatus,
    retensi_sampai: b.retensiSampai,
    menggantikan_batch_id: b.menggantikanBatchId,
    koreksi_identitas: b.koreksiIdentitas
      ? { usulan: b.koreksiIdentitas.usulan, akun_konten_toko: b.koreksiIdentitas.akunKontenToko }
      : null,
    fakta_harian_mulai: b.faktaHarianMulai,
    fakta_harian_selesai: b.faktaHarianSelesai,
    perbaikan: pdtPerbaikanToWire(b.perbaikan),
  };
}

// ===========================================================================
// G2-01 lanjutan — payload "laporan" v1 (PDT-21 Rule 21). `rakitLaporanTiktok`/
// `rakitLaporanShopee` (`@cdps/domain`) sudah camelCase; satu bentuk wire
// BERSAMA untuk kedua platform (`platform` diskriminator) supaya
// `web-internal` tidak perlu dua tipe nyaris identik. `benchmark_versi`
// SELALU ada sebagai kunci (aturan rumah #4/O43) — `null` untuk Shopee
// (asimetri asli, `PdtLaporanShopee` tidak punya field ini sama sekali),
// BUKAN kunci yang hilang.
// ===========================================================================

export interface PdtLaporanKpiWire {
  gmv: number | null;
  pesanan: number | null;
  pengunjung: number | null;
  cvr: number | null;
  /** Σ produk_diklik ÷ Σ pengunjung — berapa BARANG yang dibuka dalam satu KUNJUNGAN (penyebutnya kunjungan harian, bukan pengunjung unik sebulan; lihat `pdt.KEDALAMAN_DALAM_MIN`). Terisi di KEDUA platform; `null` berarti "tidak diketahui", bukan nol. */
  barang_per_pengunjung: number | null;
  /** `'dalam' | 'sedang' | 'dangkal'` — pembacaan `barang_per_pengunjung` terhadap ambang `@cdps/core`. `null` bila angkanya `null`. */
  kedalaman: string | null;
}

/**
 * `l.kpi` di-map EKSPLISIT, bukan di-spread. Sebelum ada
 * `barangPerPengunjung`/`kedalaman` seluruh field KPI kebetulan satu kata
 * sehingga `{ ...l.kpi }` lolos; begitu satu field camelCase lahir, spread
 * mengirim `barangPerPengunjung` ke wire dan FE yang membaca
 * `barang_per_pengunjung` diam-diam menerima `undefined` — bug kelas O43
 * (route menjawab 200, angkanya hilang). `wire.ts` adalah SATU-SATUNYA tempat
 * batas camelCase↔snake_case diterjemahkan, jadi ia diterjemahkan di sini.
 */
function pdtLaporanKpiToWire(k: pdtCore.PdtLaporanKpiRingkas): PdtLaporanKpiWire {
  return {
    gmv: k.gmv,
    pesanan: k.pesanan,
    pengunjung: k.pengunjung,
    cvr: k.cvr,
    barang_per_pengunjung: k.barangPerPengunjung,
    kedalaman: k.kedalaman,
  };
}

export interface PdtLaporanDimensiWire {
  kode: string;
  label: string;
  bobot_dasar: number;
  nilai: number | null;
  disertakan: boolean;
  bobot_efektif: number;
  label_tampil: string;
}

export interface PdtLaporanSkorWire {
  total: number | null;
  label: string | null;
  dimensi: PdtLaporanDimensiWire[];
}

export interface PdtLaporanKanalItemWire {
  kode: string;
  label: string;
  gmv: number | null;
  persen: number | null;
}

/** `lengkap: false` = ADA sumber kanal legacy yang belum tercakup (SELALU false untuk Shopee — lihat docblock `pdt.PdtLaporanKanal`, `@cdps/core`) — FE wajib menampilkan catatan, bukan diam-diam menganggap lengkap. */
export interface PdtLaporanKanalWire {
  gmv_total: number | null;
  items: PdtLaporanKanalItemWire[];
  lengkap: boolean;
}

export interface PdtLaporanIklanItemWire {
  kode: string;
  label: string;
  biaya: number | null;
  gmv: number | null;
  roas: number | null;
}

/** `null` = nol baris iklan seluruh sumber platform ini di periode ini (bukan objek kosong) — lihat docblock `pdt.PdtLaporanIklan`, `@cdps/core`. `lengkap: false` SELALU untuk Shopee (`ads_banner` legacy tidak pernah punya modul PDT); TikTok SELALU `true`. */
export interface PdtLaporanIklanWire {
  biaya: number | null;
  gmv: number | null;
  roas: number | null;
  items: PdtLaporanIklanItemWire[];
  lengkap: boolean;
}

/** `null` = nol sesi live sama sekali di periode ini (bukan `sesi: 0`) — lihat docblock `pdt.PdtLaporanLive`, `@cdps/core`. `jam`/`gmv_per_jam` SELALU `null` untuk Shopee (kolom sumbernya kosong permanen). */
export interface PdtLaporanLiveWire {
  sesi: number;
  gmv: number | null;
  vv: number | null;
  jam: number | null;
  gmv_per_sesi: number | null;
  gmv_per_jam: number | null;
}

/** `null` = nol baris video di periode ini — SELALU `null` untuk Shopee hari ini (`shopee_video` nol penulis fakta, bukan `total: 0`) — lihat docblock `pdt.PdtLaporanVideo`, `@cdps/core`. */
export interface PdtLaporanVideoWire {
  total: number;
  gmv: number | null;
  vv: number | null;
  likes: number | null;
  dibagikan: number | null;
  klik_produk: number | null;
  gmv_per_video: number | null;
  vv_per_video: number | null;
}

/** `null` = nol baris kreator sama sekali di periode ini (bukan objek kosong) — lihat docblock `pdt.PdtLaporanAfiliasi`, `@cdps/core`. `jumlah_live`/`jumlah_video` SELALU `null` untuk Shopee (`shopee_ams_afiliasi` tidak pernah menulisnya). RINGKASAN saja — bukan daftar per-kreator. */
export interface PdtLaporanAfiliasiWire {
  total_kreator: number;
  produktif: number;
  gmv: number | null;
  pesanan: number | null;
  aov: number | null;
  jumlah_live: number | null;
  jumlah_video: number | null;
  /** 2026-11-12 Affiliate Performance — Σ Estimasi Komisi (Shopee AMS). `null` = tidak diketahui (TikTok / payload beku lama). */
  komisi: number | null;
  /** GMV afiliasi ÷ komisi (diturunkan). */
  roi_komisi: number | null;
  /** GMV afiliasi ÷ GMV toko di "kanal". */
  kontribusi: number | null;
}

export interface PdtLaporanFunnelLangkahWire {
  kode: string;
  label: string;
  nilai: number | null;
  lolos: number | null;
  lolos_dari: string | null;
  catatan: string | null;
}

export interface PdtLaporanTahapMetrikWire {
  kode: string;
  label: string;
  nilai: number | null;
  satuan: pdtCore.PdtTahapSatuan;
}

export interface PdtLaporanTahapBlokWire {
  kode: pdtCore.PdtTahapKey;
  label: string;
  fokus: boolean;
  belanja: number | null;
  belanja_persen: number | null;
  metrik: PdtLaporanTahapMetrikWire[];
}

/** `null` = TikTok tanpa baris `pdt_fact_shop_daily` basis `net` periode ini, ATAU platform Shopee (mesin lama Shopee tidak punya konsep buyer-journey sama sekali — lihat docblock `pdt.PdtLaporanTahap`, `@cdps/core`). Banyak `metrik[].nilai`/`funnel[].nilai` `null` PERMANEN sampai modul TikTok Ads Manager dibangun — bukan bug. */
export interface PdtLaporanTahapWire {
  fokus: pdtCore.PdtTahapKey | null;
  funnel: PdtLaporanFunnelLangkahWire[];
  konversi_total: { nilai: number | null };
  belanja_total: number | null;
  blok: PdtLaporanTahapBlokWire[];
}

export interface PdtLaporanRekomendasiWire {
  judul: string;
  target: string;
  dampak: string;
  timeline: string;
}

/** Tidak pernah `null` — lihat docblock `pdt.PdtLaporanInsight`, `@cdps/core`: `ringkasan`/`outlook` selalu punya sesuatu untuk dikatakan bahkan saat `kpi` seluruhnya `null`. AM TIDAK menyunting field ini lewat wire — penyuntingan (kalau ada) terjadi di layar pratinjau FE sebelum kirim, lihat docblock core. */
export interface PdtLaporanInsightWire {
  ringkasan: string;
  poin: string[];
  rekomendasi_tinggi: PdtLaporanRekomendasiWire[];
  rekomendasi_sedang: PdtLaporanRekomendasiWire[];
  outlook: string;
  indikator: { nama: string; target: string }[];
}

export interface PdtLaporanProdukItemWire {
  nama_produk: string | null;
  platform_product_id: string | null;
  gmv: number | null;
  klik: number | null;
  cvr: number | null;
  kuadran: string;
}

export interface PdtLaporanProdukDistribusiWire {
  jumlah: number;
  gmv: number | null;
}

/** Ambang kuadran mode relatif — percentile p25/p75 katalog periode ini. `n` = cacah baris AKTIF yang membentuknya. */
export interface PdtLaporanProdukAmbangWire {
  traffic_rendah: number | null;
  traffic_tinggi: number | null;
  cr_rendah: number | null;
  cr_tinggi: number | null;
  n: number;
}

/** Panel "Mode Relatif" mesin lama — distribusi kedua atas baris yang SAMA, ambangnya percentile alih-alih benchmark/absolut. `null` bila nol baris aktif periode ini. */
export interface PdtLaporanProdukRelatifWire {
  distribusi: Record<string, PdtLaporanProdukDistribusiWire>;
  ambang: PdtLaporanProdukAmbangWire;
}

/**
 * `distribusi` = mode TERSIMPAN (benchmark untuk TikTok, absolut untuk Shopee)
 * — `null` bila nol baris periode ini pernah diklasifikasi. `relatif` = panel
 * kedua, dihitung saat laporan dirakit dan TIDAK disimpan. Kedua platform kini
 * mengisi keduanya (KUADRAN-SHOPEE, `docs/DECISIONS.md`).
 */
export interface PdtLaporanProdukWire {
  distribusi: Record<string, PdtLaporanProdukDistribusiWire> | null;
  top_aksi: PdtLaporanProdukItemWire[];
  top: PdtLaporanProdukTopItemWire[];
  relatif: PdtLaporanProdukRelatifWire | null;
}

export interface PdtLaporanHarianTitikWire {
  tanggal: string;
  gmv: number | null;
  pesanan: number | null;
  pengunjung: number | null;
  cvr: number | null;
}

/**
 * `null` = nol baris `pdt_fact_shop_daily` di periode ini (bukan objek kosong).
 * `titik` HANYA memuat hari yang benar-benar ada barisnya — hari yang absen
 * TIDAK diisi nol (Rule 12), jadi grafik garisnya boleh berlubang dan
 * `hari_terisi` menyebut cakupan sebenarnya. Lihat docblock
 * `pdt.PdtLaporanHarian`, `@cdps/core`.
 */
export interface PdtLaporanHarianWire {
  titik: PdtLaporanHarianTitikWire[];
  hari_terisi: number;
  gmv_tertinggi: PdtLaporanHarianTitikWire | null;
  gmv_terendah: PdtLaporanHarianTitikWire | null;
  gmv_rata_harian: number | null;
}

/** Satu baris "Top Produk by GMV" — LINTAS kuadran. `kuadran` `null` = belum/tidak terklasifikasi (SELURUH baris Shopee). */
export interface PdtLaporanProdukTopItemWire {
  nama_produk: string | null;
  platform_product_id: string | null;
  gmv: number | null;
  klik: number | null;
  /** Sumbu-X kuadran: klik (TikTok) / kunjungan halaman produk (Shopee). */
  traffic: number | null;
  /** Tayangan kartu produk di feed/pencarian — TAHAP FUNNEL DI ATAS `traffic`, bukan versi lain dari angka yang sama. */
  impresi: number | null;
  /** `klik ÷ impresi`. */
  ctr: number | null;
  cvr: number | null;
  kuadran: string | null;
}

export interface PdtLaporanKreatorItemWire {
  handle: string;
  gmv: number | null;
  gmv_live: number | null;
  gmv_video: number | null;
  pesanan: number | null;
  aov: number | null;
  jumlah_live: number | null;
  jumlah_video: number | null;
  /** 2026-11-12 — `null` bila tidak diketahui. */
  komisi: number | null;
  roi_komisi: number | null;
}

/** Daftar per-kreator di balik ringkasan `afiliasi` — "Top 10 Creator" mesin lama. `null` = nol baris kreator periode ini. */
export interface PdtLaporanKreatorWire {
  top: PdtLaporanKreatorItemWire[];
  total_kreator: number;
  kontribusi_top: number | null;
}

export interface PdtLaporanSesiLiveItemWire {
  platform_content_id: string;
  creator_handle: string | null;
  akun_toko: boolean;
  waktu_posting: string | null;
  durasi_detik: number | null;
  vv: number | null;
  gmv: number | null;
  gmv_per_jam: number | null;
  pengikut_baru: number | null;
  klik_produk: number | null;
}

/** Daftar per-sesi di balik ringkasan `live` — "Top 10 Sesi" mesin lama. `null` = nol sesi periode ini. */
export interface PdtLaporanSesiLiveWire {
  top: PdtLaporanSesiLiveItemWire[];
  total_sesi: number;
  kontribusi_top: number | null;
}

export interface PdtLaporanKampanyeItemWire {
  sumber: string;
  kampanye_id: string;
  /** Kategori iklan berbahasa dasbor platform (Shopee: Shop GMV Max/Iklan Produk/Iklan Toko/Iklan Live). */
  label: string;
  biaya: number;
  gmv: number | null;
  roas: number | null;
  tayangan: number | null;
  klik: number | null;
  pesanan: number | null;
  ctr: number | null;
  cpc: number | null;
}

/** Daftar per-kampanye di balik ringkasan `iklan` — "Per Kampanye" mesin lama. `null` = nol baris iklan periode ini. */
export interface PdtLaporanKampanyeWire {
  top: PdtLaporanKampanyeItemWire[];
  total_kampanye: number;
  tanpa_hasil: number;
  biaya_tanpa_hasil: number | null;
}

export interface PdtLaporanPromoAngkaWire {
  penjualan_dibuat: number | null;
  penjualan_siap_dikirim: number | null;
  pesanan_dibuat: number | null;
  pesanan_siap_dikirim: number | null;
}

export interface PdtLaporanPromoTipeWire extends PdtLaporanPromoAngkaWire {
  tipe: string;
}

export interface PdtLaporanPromoFlashSaleWire extends PdtLaporanPromoAngkaWire {
  produk_dilihat: number | null;
  produk_diklik: number | null;
  ctr: number | null;
  cvr: number | null;
}

/**
 * §8 mesin Shopee lama. `null` untuk TikTok SELALU (`pdt_fact_promo` nol
 * penulis fakta TikTok). `diskon_per_tipe` adalah KOMPONEN yang boleh saling
 * tumpang tindih — JANGAN dijumlah, `diskon_total` sudah menjawabnya. Kedua
 * `kontribusi_gmv_*` juga tidak boleh dijumlah (satu produk bisa ikut
 * keduanya). Lihat docblock `pdt.bangunLaporanPromo`, `@cdps/core`.
 */
export interface PdtLaporanPromoWire {
  diskon_total: PdtLaporanPromoAngkaWire | null;
  diskon_per_tipe: PdtLaporanPromoTipeWire[];
  flash_sale: PdtLaporanPromoFlashSaleWire | null;
  kontribusi_gmv_diskon: number | null;
  kontribusi_gmv_flash_sale: number | null;
}

/** Seluruh rasio di sini PECAHAN (0..1) — kolom "%" sumbernya sudah dinormalkan di `@cdps/core`, FE tidak perlu aturan format kedua. */
export interface PdtLaporanLayananChatWire {
  baris_sumber: number;
  pengunjung: number | null;
  chat_masuk: number | null;
  chat_dibalas: number | null;
  response_rate: number | null;
  waktu_respon_detik: number | null;
  csat: number | null;
  total_pesanan: number | null;
  penjualan: number | null;
  konversi_chat_dibalas: number | null;
}

export interface PdtLaporanPenaltiWire {
  poin: number;
  deskripsi: string;
  durasi: string;
}

/**
 * §9 mesin Shopee lama. `null` untuk TikTok SELALU. `cancel_rate`/
 * `gmv_pesanan_selesai` — G4-03 aksi 1/7, read-only PERMANEN (tidak pernah
 * menulis `pdt_usulan`, `docs/DECISIONS.md` 2026-09-18
 * `G4-03-DIVISI-STORE-OPS`). Retur mesin lama TETAP TIDAK ADA di sini —
 * `pdt_fact_shop_daily` tidak punya kolom retur sama sekali.
 */
export interface PdtLaporanLayananWire {
  chat: PdtLaporanLayananChatWire | null;
  poin_penalti_total: number | null;
  penalti: PdtLaporanPenaltiWire[];
  cancel_rate: number | null;
  gmv_pesanan_selesai: number | null;
}

/** F-01 (M20 R8). */
export interface PdtLaporanTokopediaPerubahanWire {
  gmv: number | null;
  pesanan: number | null;
  pengunjung: number | null;
  produk_terjual: number | null;
  pembeli: number | null;
}

export interface PdtLaporanTokopediaWire {
  gmv: number;
  pesanan: number;
  pengunjung: number;
  cvr: number | null;
  produk_terjual: number | null;
  pembeli: number | null;
  perubahan: PdtLaporanTokopediaPerubahanWire;
}

export interface PdtLaporanWire {
  schema: string;
  platform: string;
  client_platform_id: number;
  /** Tanggal awal periode — untuk laporan `mingguan` ini hari Senin (nama field dipertahankan). */
  periode_awal_bulan: string;
  /** PDT-MINGGUAN — `bulanan` | `mingguan`; payload beku lama ⇒ `bulanan`. */
  jenis_periode: string;
  /** Tanggal akhir periode (inklusif); `null` di payload beku lama. */
  periode_selesai: string | null;
  generated_at: string;
  kpi: PdtLaporanKpiWire;
  harian: PdtLaporanHarianWire | null;
  kanal: PdtLaporanKanalWire;
  iklan: PdtLaporanIklanWire | null;
  live: PdtLaporanLiveWire | null;
  video: PdtLaporanVideoWire | null;
  produk: PdtLaporanProdukWire | null;
  afiliasi: PdtLaporanAfiliasiWire | null;
  kreator: PdtLaporanKreatorWire | null;
  sesi_live: PdtLaporanSesiLiveWire | null;
  kampanye: PdtLaporanKampanyeWire | null;
  /** `null` untuk TikTok SELALU. */
  promo: PdtLaporanPromoWire | null;
  /** `null` untuk TikTok SELALU. */
  layanan: PdtLaporanLayananWire | null;
  /** 2026-11-12 — `null` untuk TikTok SELALU; `null` juga untuk payload beku lama. */
  video_shopee: PdtLaporanVideoShopeeWire | null;
  /** 2026-11-12 — `null` untuk TikTok SELALU; `null` juga untuk payload beku lama. */
  meta_cpas: PdtLaporanMetaCpasWire | null;
  tahap: PdtLaporanTahapWire | null;
  /** F-01 (M20 R8) — `null` untuk Shopee SELALU (berkas Tokopedia menumpang batch TikTok Shop). */
  tokopedia: PdtLaporanTokopediaWire | null;
  skor: PdtLaporanSkorWire;
  /** `null` untuk Shopee (nol benchmark, asimetri asli mesin produksi) — TIDAK PERNAH kunci yang hilang. */
  benchmark_versi: number | null;
  insight: PdtLaporanInsightWire;
  /** M20 R2 — catatan kelengkapan data, untuk mata AM. Mode render `klien` tidak membangunnya. */
  kelengkapan: PdtLaporanKelengkapanWire;
}

/** M20 R2 — satu baris kelengkapan. `modul_hilang` kosong kalau `lengkap`. */
export interface PdtLaporanKelengkapanBarisWire {
  bagian: string;
  lengkap: boolean;
  alasan: string;
  modul_hilang: string[];
}

export interface PdtLaporanKelengkapanWire {
  semua_lengkap: boolean;
  baris: PdtLaporanKelengkapanBarisWire[];
}

function pdtLaporanKelengkapanToWire(k: pdtCore.PdtLaporanKelengkapan): PdtLaporanKelengkapanWire {
  return {
    semua_lengkap: k.semuaLengkap,
    baris: k.baris.map((b) => ({
      bagian: b.bagian,
      lengkap: b.lengkap,
      alasan: b.alasan,
      modul_hilang: b.modulHilang,
    })),
  };
}

function pdtLaporanHarianTitikToWire(t: pdtCore.PdtLaporanHarianTitik): PdtLaporanHarianTitikWire {
  return { tanggal: t.tanggal, gmv: t.gmv, pesanan: t.pesanan, pengunjung: t.pengunjung, cvr: t.cvr };
}

function pdtLaporanHarianToWire(h: pdtCore.PdtLaporanHarian | null): PdtLaporanHarianWire | null {
  if (h == null) return null;
  return {
    titik: h.titik.map(pdtLaporanHarianTitikToWire),
    hari_terisi: h.hariTerisi,
    gmv_tertinggi: h.gmvTertinggi == null ? null : pdtLaporanHarianTitikToWire(h.gmvTertinggi),
    gmv_terendah: h.gmvTerendah == null ? null : pdtLaporanHarianTitikToWire(h.gmvTerendah),
    gmv_rata_harian: h.gmvRataHarian,
  };
}

function pdtLaporanSkorToWire(s: pdtCore.PdtSkorHasilTiktok | pdtCore.PdtSkorHasilShopee): PdtLaporanSkorWire {
  return {
    total: s.total,
    label: s.label,
    dimensi: s.dimensi.map((d) => ({
      kode: d.kode,
      label: d.label,
      bobot_dasar: d.bobotDasar,
      nilai: d.nilai,
      disertakan: d.disertakan,
      bobot_efektif: d.bobotEfektif,
      label_tampil: d.labelTampil,
    })),
  };
}

function pdtLaporanKanalToWire(k: pdtCore.PdtLaporanKanal): PdtLaporanKanalWire {
  return {
    gmv_total: k.gmvTotal,
    items: k.items.map((i) => ({ kode: i.kode, label: i.label, gmv: i.gmv, persen: i.persen })),
    lengkap: k.lengkap,
  };
}

function pdtLaporanIklanToWire(i: pdtCore.PdtLaporanIklan | null): PdtLaporanIklanWire | null {
  if (i == null) return null;
  return {
    biaya: i.biaya, gmv: i.gmv, roas: i.roas,
    items: i.items.map((it) => ({ kode: it.kode, label: it.label, biaya: it.biaya, gmv: it.gmv, roas: it.roas })),
    lengkap: i.lengkap,
  };
}

function pdtLaporanLiveToWire(l: pdtCore.PdtLaporanLive | null): PdtLaporanLiveWire | null {
  if (l == null) return null;
  return { sesi: l.sesi, gmv: l.gmv, vv: l.vv, jam: l.jam, gmv_per_sesi: l.gmvPerSesi, gmv_per_jam: l.gmvPerJam };
}

function pdtLaporanVideoToWire(v: pdtCore.PdtLaporanVideo | null): PdtLaporanVideoWire | null {
  if (v == null) return null;
  return {
    total: v.total, gmv: v.gmv, vv: v.vv, likes: v.likes, dibagikan: v.dibagikan, klik_produk: v.klikProduk,
    gmv_per_video: v.gmvPerVideo, vv_per_video: v.vvPerVideo,
  };
}

function pdtLaporanProdukToWire(p: pdtCore.PdtLaporanProduk | null): PdtLaporanProdukWire | null {
  if (p == null) return null;
  return {
    distribusi: p.distribusi,
    top_aksi: p.topAksi.map((x) => ({
      nama_produk: x.namaProduk, platform_product_id: x.platformProductId, gmv: x.gmv, klik: x.klik, cvr: x.cvr, kuadran: x.kuadran,
    })),
    relatif: p.relatif == null ? null : {
      distribusi: p.relatif.distribusi,
      ambang: {
        traffic_rendah: p.relatif.ambang.trafficRendah,
        traffic_tinggi: p.relatif.ambang.trafficTinggi,
        cr_rendah: p.relatif.ambang.crRendah,
        cr_tinggi: p.relatif.ambang.crTinggi,
        n: p.relatif.ambang.n,
      },
    },
    top: p.top.map((x) => ({
      nama_produk: x.namaProduk, platform_product_id: x.platformProductId, gmv: x.gmv, klik: x.klik,
      traffic: x.traffic, impresi: x.impresi, ctr: x.ctr, cvr: x.cvr, kuadran: x.kuadran,
    })),
  };
}

function pdtLaporanKreatorToWire(k: pdtCore.PdtLaporanKreator | null): PdtLaporanKreatorWire | null {
  if (k == null) return null;
  return {
    top: k.top.map((x) => ({
      handle: x.handle, gmv: x.gmv, gmv_live: x.gmvLive, gmv_video: x.gmvVideo,
      pesanan: x.pesanan, aov: x.aov, jumlah_live: x.jumlahLive, jumlah_video: x.jumlahVideo,
      komisi: x.komisi ?? null, roi_komisi: x.roiKomisi ?? null,
    })),
    total_kreator: k.totalKreator,
    kontribusi_top: k.kontribusiTop,
  };
}

function pdtLaporanSesiLiveToWire(s: pdtCore.PdtLaporanSesiLive | null): PdtLaporanSesiLiveWire | null {
  if (s == null) return null;
  return {
    top: s.top.map((x) => ({
      platform_content_id: x.platformContentId, creator_handle: x.creatorHandle, akun_toko: x.akunToko,
      waktu_posting: x.waktuPosting, durasi_detik: x.durasiDetik, vv: x.vv, gmv: x.gmv,
      gmv_per_jam: x.gmvPerJam, pengikut_baru: x.pengikutBaru, klik_produk: x.klikProduk,
    })),
    total_sesi: s.totalSesi,
    kontribusi_top: s.kontribusiTop,
  };
}

function pdtLaporanKampanyeToWire(k: pdtCore.PdtLaporanKampanye | null): PdtLaporanKampanyeWire | null {
  if (k == null) return null;
  return {
    top: k.top.map((x) => ({
      sumber: x.sumber, kampanye_id: x.kampanyeId, label: x.label, biaya: x.biaya, gmv: x.gmv, roas: x.roas,
      tayangan: x.tayangan, klik: x.klik, pesanan: x.pesanan, ctr: x.ctr, cpc: x.cpc,
    })),
    total_kampanye: k.totalKampanye,
    tanpa_hasil: k.tanpaHasil,
    biaya_tanpa_hasil: k.biayaTanpaHasil,
  };
}

const pdtPromoAngkaToWire = (a: pdtCore.PdtLaporanPromoAngka): PdtLaporanPromoAngkaWire => ({
  penjualan_dibuat: a.penjualanDibuat,
  penjualan_siap_dikirim: a.penjualanSiapDikirim,
  pesanan_dibuat: a.pesananDibuat,
  pesanan_siap_dikirim: a.pesananSiapDikirim,
});

function pdtLaporanPromoToWire(p: pdtCore.PdtLaporanPromo | null): PdtLaporanPromoWire | null {
  if (p == null) return null;
  return {
    diskon_total: p.diskonTotal == null ? null : pdtPromoAngkaToWire(p.diskonTotal),
    diskon_per_tipe: p.diskonPerTipe.map((t) => ({ tipe: t.tipe, ...pdtPromoAngkaToWire(t) })),
    flash_sale: p.flashSale == null ? null : {
      ...pdtPromoAngkaToWire(p.flashSale),
      produk_dilihat: p.flashSale.produkDilihat,
      produk_diklik: p.flashSale.produkDiklik,
      ctr: p.flashSale.ctr,
      cvr: p.flashSale.cvr,
    },
    kontribusi_gmv_diskon: p.kontribusiGmvDiskon,
    kontribusi_gmv_flash_sale: p.kontribusiGmvFlashSale,
  };
}

function pdtLaporanLayananToWire(l: pdtCore.PdtLaporanLayanan | null): PdtLaporanLayananWire | null {
  if (l == null) return null;
  return {
    chat: l.chat == null ? null : {
      baris_sumber: l.chat.barisSumber,
      pengunjung: l.chat.pengunjung,
      chat_masuk: l.chat.chatMasuk,
      chat_dibalas: l.chat.chatDibalas,
      response_rate: l.chat.responseRate,
      waktu_respon_detik: l.chat.waktuResponDetik,
      csat: l.chat.csat,
      total_pesanan: l.chat.totalPesanan,
      penjualan: l.chat.penjualan,
      konversi_chat_dibalas: l.chat.konversiChatDibalas,
    },
    poin_penalti_total: l.poinPenaltiTotal,
    penalti: l.penalti.map((p) => ({ poin: p.poin, deskripsi: p.deskripsi, durasi: p.durasi })),
    cancel_rate: l.cancelRate,
    gmv_pesanan_selesai: l.gmvPesananSelesai,
  };
}

function pdtLaporanAfiliasiToWire(a: pdtCore.PdtLaporanAfiliasi | null): PdtLaporanAfiliasiWire | null {
  if (a == null) return null;
  return {
    total_kreator: a.totalKreator, produktif: a.produktif, gmv: a.gmv, pesanan: a.pesanan, aov: a.aov,
    jumlah_live: a.jumlahLive, jumlah_video: a.jumlahVideo,
    komisi: a.komisi ?? null, roi_komisi: a.roiKomisi ?? null, kontribusi: a.kontribusi ?? null,
  };
}

/** 2026-11-12 — ringkasan Video Shopee (agregat akun per periode, BUKAN per video). `null` = berkas tidak diunggah / TikTok / payload beku lama. */
export interface PdtLaporanVideoShopeeSumberWire {
  label: string;
  ditonton: number | null;
  penonton: number | null;
  penonton_efektif: number | null;
}

export interface PdtLaporanVideoShopeeWire {
  aktif: boolean;
  gmv_dibuat: number | null;
  gmv_siap_dikirim: number | null;
  pesanan_dibuat: number | null;
  pesanan_siap_dikirim: number | null;
  produk_terjual: number | null;
  pembeli: number | null;
  penonton: number | null;
  ditonton: number | null;
  penonton_efektif: number | null;
  ctr: number | null;
  atc: number | null;
  klik_produk: number | null;
  suka: number | null;
  dibagikan: number | null;
  komentar: number | null;
  pengikut_baru: number | null;
  tingkat_selesai: number | null;
  cr_penonton: number | null;
  kontribusi: number | null;
  sumber_penonton: PdtLaporanVideoShopeeSumberWire[];
}

function pdtLaporanVideoShopeeToWire(v: pdtCore.PdtLaporanVideoShopee | null | undefined): PdtLaporanVideoShopeeWire | null {
  if (v == null) return null;
  return {
    aktif: v.aktif, gmv_dibuat: v.gmvDibuat, gmv_siap_dikirim: v.gmvSiapDikirim, pesanan_dibuat: v.pesananDibuat,
    pesanan_siap_dikirim: v.pesananSiapDikirim, produk_terjual: v.produkTerjual, pembeli: v.pembeli,
    penonton: v.penonton, ditonton: v.ditonton, penonton_efektif: v.penontonEfektif, ctr: v.ctr, atc: v.atc,
    klik_produk: v.klikProduk, suka: v.suka, dibagikan: v.dibagikan, komentar: v.komentar,
    pengikut_baru: v.pengikutBaru, tingkat_selesai: v.tingkatSelesai, cr_penonton: v.crPenonton,
    kontribusi: v.kontribusi,
    sumber_penonton: v.sumberPenonton.map((x) => ({ label: x.label, ditonton: x.ditonton, penonton: x.penonton, penonton_efektif: x.penontonEfektif })),
  };
}

/** 2026-11-12 — Meta CPAS (`pdt_fact_ads` sumber `meta_ads`), terpisah dari Iklan Shopee. `null` = berkas tidak diunggah / TikTok / payload beku lama. */
export interface PdtLaporanMetaCpasKampanyeWire {
  kampanye: string;
  biaya: number | null;
  gmv: number | null;
  roas: number | null;
  tayangan: number | null;
  klik: number | null;
  ctr: number | null;
  cpc: number | null;
}

export interface PdtLaporanMetaCpasWire {
  biaya: number | null;
  gmv: number | null;
  roas: number | null;
  tayangan: number | null;
  klik: number | null;
  ctr: number | null;
  cpc: number | null;
  cpm: number | null;
  total_kampanye: number;
  kampanye: PdtLaporanMetaCpasKampanyeWire[];
}

function pdtLaporanMetaCpasToWire(m: pdtCore.PdtLaporanMetaCpas | null | undefined): PdtLaporanMetaCpasWire | null {
  if (m == null) return null;
  return {
    biaya: m.biaya, gmv: m.gmv, roas: m.roas, tayangan: m.tayangan, klik: m.klik, ctr: m.ctr, cpc: m.cpc, cpm: m.cpm,
    total_kampanye: m.totalKampanye,
    kampanye: m.kampanye.map((k) => ({ kampanye: k.kampanye, biaya: k.biaya, gmv: k.gmv, roas: k.roas, tayangan: k.tayangan, klik: k.klik, ctr: k.ctr, cpc: k.cpc })),
  };
}

function pdtLaporanTahapToWire(t: pdtCore.PdtLaporanTahap | null): PdtLaporanTahapWire | null {
  if (t == null) return null;
  return {
    fokus: t.fokus,
    funnel: t.funnel.map((f) => ({ kode: f.kode, label: f.label, nilai: f.nilai, lolos: f.lolos, lolos_dari: f.lolosDari, catatan: f.catatan })),
    konversi_total: { nilai: t.konversiTotal.nilai },
    belanja_total: t.belanjaTotal,
    blok: t.blok.map((b) => ({
      kode: b.kode, label: b.label, fokus: b.fokus, belanja: b.belanja, belanja_persen: b.belanjaPersen,
      metrik: b.metrik.map((m) => ({ kode: m.kode, label: m.label, nilai: m.nilai, satuan: m.satuan })),
    })),
  };
}

/**
 * G2-01-INSIGHT-EDIT — bentuk body draf sunting AM (`POST .../laporan/kirim`),
 * field `insight` opsional. Pola sama `InsightDraftBody`/`toInsightDraft` milik
 * M14 (dicabut Gelombang G, lihat `docs/DECISIONS.md`): diteruskan UTUH
 * termasuk string kosong/kunci hilang — core
 * (`pdt.normalizePdtInsightDraft`) yang memutuskan apa yang kurang dan
 * mengucapkannya dalam Bahasa Indonesia, bukan lapisan ini. Tidak ikut
 * `PdtLaporanInsightWire` (bentuk RESPONS, field wajib) — ini bentuk
 * REQUEST draf, seluruh field opsional/longgar tipenya karena datang dari
 * form yang bisa mengirim apa saja.
 */
export interface PdtInsightDraftBody {
  ringkasan?: string;
  poin?: string[];
  rekomendasi_tinggi?: PdtLaporanRekomendasiWire[];
  rekomendasi_sedang?: PdtLaporanRekomendasiWire[];
  outlook?: string;
  indikator?: { nama: string; target: string }[];
}

export function toPdtInsightDraft(b: PdtInsightDraftBody): pdtCore.PdtInsightDraft {
  return {
    ringkasan: b.ringkasan,
    poin: b.poin,
    rekomendasi_tinggi: b.rekomendasi_tinggi,
    rekomendasi_sedang: b.rekomendasi_sedang,
    outlook: b.outlook,
    indikator: b.indikator,
  };
}

function pdtLaporanInsightToWire(i: pdtCore.PdtLaporanInsight): PdtLaporanInsightWire {
  const rekomendasi = (r: pdtCore.PdtLaporanRekomendasi): PdtLaporanRekomendasiWire =>
    ({ judul: r.judul, target: r.target, dampak: r.dampak, timeline: r.timeline });
  return {
    ringkasan: i.ringkasan,
    poin: i.poin,
    rekomendasi_tinggi: i.rekomendasiTinggi.map(rekomendasi),
    rekomendasi_sedang: i.rekomendasiSedang.map(rekomendasi),
    outlook: i.outlook,
    indikator: i.indikator,
  };
}

function pdtLaporanTokopediaToWire(t: pdtCore.PdtLaporanTokopedia | null): PdtLaporanTokopediaWire | null {
  if (t == null) return null;
  return {
    gmv: t.gmv,
    pesanan: t.pesanan,
    pengunjung: t.pengunjung,
    cvr: t.cvr,
    produk_terjual: t.produkTerjual,
    pembeli: t.pembeli,
    perubahan: {
      gmv: t.perubahan.gmv,
      pesanan: t.perubahan.pesanan,
      pengunjung: t.perubahan.pengunjung,
      produk_terjual: t.perubahan.produkTerjual,
      pembeli: t.perubahan.pembeli,
    },
  };
}

export function pdtLaporanTiktokToWire(l: pdtCore.PdtLaporanTiktok): PdtLaporanWire {
  return {
    schema: l.schema,
    platform: l.platform,
    client_platform_id: l.clientPlatformId,
    periode_awal_bulan: l.periodeAwalBulan,
    jenis_periode: l.jenisPeriode ?? 'bulanan',
    periode_selesai: l.periodeSelesai ?? null,
    generated_at: l.generatedAt,
    kpi: pdtLaporanKpiToWire(l.kpi),
    harian: pdtLaporanHarianToWire(l.harian),
    kanal: pdtLaporanKanalToWire(l.kanal),
    iklan: pdtLaporanIklanToWire(l.iklan),
    live: pdtLaporanLiveToWire(l.live),
    video: pdtLaporanVideoToWire(l.video),
    produk: pdtLaporanProdukToWire(l.produk),
    afiliasi: pdtLaporanAfiliasiToWire(l.afiliasi),
    kreator: pdtLaporanKreatorToWire(l.kreator),
    sesi_live: pdtLaporanSesiLiveToWire(l.sesiLive),
    kampanye: pdtLaporanKampanyeToWire(l.kampanye),
    promo: null,
    layanan: null,
    video_shopee: null,
    meta_cpas: null,
    tahap: pdtLaporanTahapToWire(l.tahap),
    tokopedia: pdtLaporanTokopediaToWire(l.tokopedia),
    skor: pdtLaporanSkorToWire(l.skor),
    benchmark_versi: l.benchmarkVersi,
    insight: pdtLaporanInsightToWire(l.insight),
    kelengkapan: pdtLaporanKelengkapanToWire(l.kelengkapan),
  };
}

export function pdtLaporanShopeeToWire(l: pdtCore.PdtLaporanShopee): PdtLaporanWire {
  return {
    schema: l.schema,
    platform: l.platform,
    client_platform_id: l.clientPlatformId,
    periode_awal_bulan: l.periodeAwalBulan,
    jenis_periode: l.jenisPeriode ?? 'bulanan',
    periode_selesai: l.periodeSelesai ?? null,
    generated_at: l.generatedAt,
    kpi: pdtLaporanKpiToWire(l.kpi),
    harian: pdtLaporanHarianToWire(l.harian),
    kanal: pdtLaporanKanalToWire(l.kanal),
    iklan: pdtLaporanIklanToWire(l.iklan),
    live: pdtLaporanLiveToWire(l.live),
    video: pdtLaporanVideoToWire(l.video),
    produk: pdtLaporanProdukToWire(l.produk),
    afiliasi: pdtLaporanAfiliasiToWire(l.afiliasi),
    kreator: pdtLaporanKreatorToWire(l.kreator),
    sesi_live: pdtLaporanSesiLiveToWire(l.sesiLive),
    kampanye: pdtLaporanKampanyeToWire(l.kampanye),
    promo: pdtLaporanPromoToWire(l.promo),
    layanan: pdtLaporanLayananToWire(l.layanan),
    video_shopee: pdtLaporanVideoShopeeToWire(l.videoShopee),
    meta_cpas: pdtLaporanMetaCpasToWire(l.metaCpas),
    tahap: null,
    tokopedia: null,
    skor: pdtLaporanSkorToWire(l.skor),
    benchmark_versi: null,
    insight: pdtLaporanInsightToWire(l.insight),
    kelengkapan: pdtLaporanKelengkapanToWire(l.kelengkapan),
  };
}

// G2-01 — POST /account/pdt/laporan/kirim (Flow B langkah 4, "Kirim ke
// klien"). `laporan` di dalam bertipe SAMA (`PdtLaporanWire`) dengan
// `GET /account/pdt/laporan` — bentuk beku yang dikirim persis bentuk yang
// dilihat AM sebelum menekan tombol (Rule 21-22).
export interface PdtLaporanKirimanWire {
  id: number;
  client_platform_id: number;
  /** PDT-MINGGUAN — `bulanan` | `mingguan`. */
  jenis_periode: string;
  periode_mulai: string;
  periode_selesai: string;
  parser_versi: number;
  /** Rule 23 — `null` untuk Shopee (nol benchmark bernomor, migrasi `20261031010000`). */
  benchmark_versi: number | null;
  dikirim_pada: string;
  dikirim_oleh: string;
  /** Flow B langkah 5 — id kiriman sebelumnya bila ini kirim-ulang/revisi. `null` = kiriman pertama. */
  menggantikan_kiriman_id: number | null;
  laporan: PdtLaporanWire;
}

export function pdtLaporanKirimanToWire(k: pdt.PdtLaporanKirimanHasil): PdtLaporanKirimanWire {
  return {
    id: k.id,
    client_platform_id: k.clientPlatformId,
    jenis_periode: k.jenisPeriode,
    periode_mulai: k.periodeMulai,
    periode_selesai: k.periodeSelesai,
    parser_versi: k.parserVersi,
    benchmark_versi: k.benchmarkVersi,
    dikirim_pada: k.dikirimPada,
    dikirim_oleh: k.dikirimOleh,
    menggantikan_kiriman_id: k.menggantikanKirimanId,
    laporan: k.laporan.platform === 'tiktok' ? pdtLaporanTiktokToWire(k.laporan) : pdtLaporanShopeeToWire(k.laporan),
  };
}

// G2-01 — GET /account/pdt/laporan/kiriman (riwayat kiriman, Flow B langkah
// 5). Bentuk SAMA dengan `PdtLaporanKirimanWire` MINUS `laporan` — daftar ini
// untuk "kapan/oleh siapa/revisi dari yang mana", bukan isi snapshot beku
// (lihat docblock `pdt.riwayatKirimanPdt`). Interface PENUH (bukan `Omit<>`)
// supaya `shape-parity.test.ts` (regex `export interface`) ikut memindainya.
export interface PdtKirimanRingkasWire {
  id: number;
  client_platform_id: number;
  /** PDT-MINGGUAN — `bulanan` | `mingguan`. */
  jenis_periode: string;
  periode_mulai: string;
  periode_selesai: string;
  parser_versi: number;
  benchmark_versi: number | null;
  dikirim_pada: string;
  dikirim_oleh: string;
  menggantikan_kiriman_id: number | null;
}

export function pdtKirimanRingkasToWire(k: pdt.PdtKirimanRingkas): PdtKirimanRingkasWire {
  return {
    id: k.id,
    client_platform_id: k.clientPlatformId,
    jenis_periode: k.jenisPeriode,
    periode_mulai: k.periodeMulai,
    periode_selesai: k.periodeSelesai,
    parser_versi: k.parserVersi,
    benchmark_versi: k.benchmarkVersi,
    dikirim_pada: k.dikirimPada,
    dikirim_oleh: k.dikirimOleh,
    menggantikan_kiriman_id: k.menggantikanKirimanId,
  };
}

// ---------------------------------------------------------------------------
// PDT-WAJIB-STRG — kewajiban Laporan PDT (`packages/domain/src/pdt-wajib.ts`).
// ---------------------------------------------------------------------------

export interface PdtLaporanWajibWire {
  client_platform_id: number | null;
  platform: string;
  periode: string;
  tenggat: string;
  berjalan: boolean;
  status: pdtWajib.StatusLaporanWajib;
  terlambat: boolean;
}

export interface PdtKewajibanLayananWire {
  service_id: string;
  service_name: string;
  client_id: string;
  toko: string;
  owner_am: string | null;
  owner_am_nama: string;
  wajib: boolean;
  alasan: pdtWajib.AlasanKebutuhan;
  toko_kurang: string[];
  laporan: PdtLaporanWajibWire[];
}

export interface PdtTagihanLaporanWire extends PdtLaporanWajibWire {
  client_id: string;
  toko: string;
  owner_am: string | null;
  owner_am_nama: string;
  layanan: string[];
}

export function pdtLaporanWajibToWire(l: pdtWajib.LaporanWajib): PdtLaporanWajibWire {
  return {
    client_platform_id: l.clientPlatformId,
    platform: l.platform,
    periode: l.periode,
    tenggat: l.tenggat,
    berjalan: l.berjalan,
    status: l.status,
    terlambat: l.terlambat,
  };
}

export function pdtKewajibanLayananToWire(k: pdtWajib.KewajibanLayanan): PdtKewajibanLayananWire {
  return {
    service_id: k.serviceId,
    service_name: k.serviceName,
    client_id: k.clientId,
    toko: k.toko,
    owner_am: k.ownerAm,
    owner_am_nama: k.ownerAmNama,
    wajib: k.wajib,
    alasan: k.alasan,
    toko_kurang: k.tokoKurang,
    laporan: k.laporan.map(pdtLaporanWajibToWire),
  };
}

export function pdtTagihanLaporanToWire(t: pdtWajib.TagihanLaporan): PdtTagihanLaporanWire {
  return {
    ...pdtLaporanWajibToWire(t),
    client_id: t.clientId,
    toko: t.toko,
    owner_am: t.ownerAm,
    owner_am_nama: t.ownerAmNama,
    layanan: t.layanan,
  };
}

// ---------------------------------------------------------------------------
// M20 Gelombang C — revisi insight + publikasi (`packages/domain/src/pdt.ts`
// `bacaInsightKiriman`/`simpanInsightKiriman`/dst). `PdtLaporanInsightRowWire`
// membawa TUJUH bidang (enam narasi + `tahap_narasi`) plus metadata revisi —
// beda dari `PdtLaporanInsightWire` di atas, yang HANYA enam bidang narasi
// tertanam di dalam payload laporan beku (nol metadata revisi di sana, nol
// `tahap_narasi` — payload itu tidak pernah punya field itu).
// ---------------------------------------------------------------------------

export interface PdtLaporanInsightRowWire {
  kiriman_id: number;
  revisi: number;
  sumber: 'mesin' | 'am';
  ringkasan: string;
  poin: string[];
  rekomendasi_tinggi: PdtLaporanRekomendasiWire[];
  rekomendasi_sedang: PdtLaporanRekomendasiWire[];
  outlook: string;
  indikator: { nama: string; target: string }[];
  tahap_narasi: string | null;
  ditulis_oleh: string;
  ditulis_pada: string;
}

function pdtRekomendasiToWire(r: pdtCore.PdtLaporanRekomendasi): PdtLaporanRekomendasiWire {
  return { judul: r.judul, target: r.target, dampak: r.dampak, timeline: r.timeline };
}

export function pdtLaporanInsightRowToWire(r: pdt.PdtLaporanInsightRow): PdtLaporanInsightRowWire {
  return {
    kiriman_id: r.kirimanId,
    revisi: r.revisi,
    sumber: r.sumber,
    ringkasan: r.ringkasan,
    poin: r.poin,
    rekomendasi_tinggi: r.rekomendasiTinggi.map(pdtRekomendasiToWire),
    rekomendasi_sedang: r.rekomendasiSedang.map(pdtRekomendasiToWire),
    outlook: r.outlook,
    indikator: r.indikator,
    tahap_narasi: r.tahapNarasi,
    ditulis_oleh: r.ditulisOleh,
    ditulis_pada: r.ditulisPada,
  };
}

export interface PdtLaporanPublikasiWire {
  kiriman_id: number;
  status: '[Draf]' | '[Terbit]' | '[Dicabut]';
  insight_revisi: number;
  diterbitkan_pada: string | null;
  diterbitkan_oleh: string | null;
  alasan_cabut: string | null;
}

export function pdtLaporanPublikasiToWire(p: pdt.PdtLaporanPublikasiRow): PdtLaporanPublikasiWire {
  return {
    kiriman_id: p.kirimanId,
    status: p.status,
    insight_revisi: p.insightRevisi,
    diterbitkan_pada: p.diterbitkanPada,
    diterbitkan_oleh: p.diterbitkanOleh,
    alasan_cabut: p.alasanCabut,
  };
}

/** GET .../insight — gabungan revisi terbaru + status publikasi (layar editor C-04). */
export interface PdtInsightStateWire {
  kiriman_id: number;
  terbaru: PdtLaporanInsightRowWire;
  publikasi: PdtLaporanPublikasiWire;
  /** Pembaca ini boleh Terbitkan/Cabut? (`canTerbitkanLaporan`, PDT-ADS-BANTU-AM). */
  boleh_terbitkan: boolean;
}

export function pdtInsightStateToWire(s: pdt.PdtInsightState): PdtInsightStateWire {
  return {
    kiriman_id: s.kirimanId,
    terbaru: pdtLaporanInsightRowToWire(s.terbaru),
    publikasi: pdtLaporanPublikasiToWire(s.publikasi),
    boleh_terbitkan: s.bolehTerbitkan,
  };
}

/**
 * PUT .../insight — body draf suntingan C-04, TUJUH bidang (enam narasi sama
 * persis `PdtInsightDraftBody` di atas + `tahap_narasi`, bidang BARU khusus
 * Gelombang C). Diteruskan UTUH ke `pdt.simpanInsightKiriman` (pass-through,
 * pola sama `PdtInsightDraftBody`/`toPdtInsightDraft`) — validasi & pesan BI
 * `[...]` tugas domain/core, bukan lapisan ini.
 */
export interface PdtInsightEditDraftBody {
  ringkasan?: string;
  poin?: string[];
  rekomendasi_tinggi?: PdtLaporanRekomendasiWire[];
  rekomendasi_sedang?: PdtLaporanRekomendasiWire[];
  outlook?: string;
  indikator?: { nama: string; target: string }[];
  tahap_narasi?: string;
}

export function toPdtInsightEditDraft(b: PdtInsightEditDraftBody): pdt.PdtInsightEditDraft {
  return {
    ringkasan: b.ringkasan,
    poin: b.poin,
    rekomendasi_tinggi: b.rekomendasi_tinggi,
    rekomendasi_sedang: b.rekomendasi_sedang,
    outlook: b.outlook,
    indikator: b.indikator,
    tahap_narasi: b.tahap_narasi,
  };
}

// --- Katalog pilar Section E (GET /strategi/katalog-pilar) -----------------

/**
 * Satu aksi katalog di wire. Daftar pilihan editor pilar manual, penerus jalur
 * AM Co-Pilot yang pensiun 2026-09-21 — bedanya katalog ini tidak menyentuh
 * `riset_awal_analisa` sama sekali, jadi klien tanpa Riset Awal tetap bisa
 * mengisi E-3…E-10.
 */
export interface KatalogPilarAksiWire {
  kode: string;
  pilar: string;
  jenis: string;
  divisi: string;
  nama: string;
  deskripsi: string;
  jembatan: string;
  unit: string;
  arah: string;
  minggu: number;
  field_id_bukti: string;
  quick_win: boolean;
  platform: string[];
  relevan_saat: string[];
}

/** camelCase domain → snake_case wire. Nol kunci yang dihilangkan (O43). */
export function katalogPilarAksiToWire(a: strategi.KatalogPilarAksi): KatalogPilarAksiWire {
  return {
    kode: a.kode,
    pilar: a.pilar,
    jenis: a.jenis,
    divisi: a.divisi,
    nama: a.nama,
    deskripsi: a.deskripsi,
    jembatan: a.jembatan,
    unit: a.unit,
    arah: a.arah,
    minggu: a.minggu,
    field_id_bukti: a.fieldIdBukti,
    quick_win: a.quickWin,
    platform: [...a.platform],
    relevan_saat: [...a.relevanSaat],
  };
}

// ---------------------------------------------------------------------------
// M21 Tugas Grok Bot (docs/prd/CDPS_Module21_Tugas_Grok_Bot.md §6, §8.2).
// snake_case, `null` eksplisit — kunci yang hilang lebih berbahaya daripada null.
// ---------------------------------------------------------------------------
const isoOrNull = (d: Date | null): string | null => (d ? d.toISOString() : null);

export interface GrokTaskWire {
  id: string;
  judul: string;
  instruksi: string;
  status: string;
  created_by: string;
  pembuat_nama: string | null;
  division: string;
  run_seq: number;
  pesan_seq: number;
  batch_seq: number;
  revisi_ke: number;
  hasil_versi: number;
  hasil_diterima_versi: number | null;
  dimulai_pada: string | null;
  hasil_siap_pada: string | null;
  selesai_pada: string | null;
  dibatalkan_pada: string | null;
  gagal_pada: string | null;
  alasan_pembatalan: string;
  alasan_gagal: string;
  jumlah_draft: number;
  created_at: string;
  updated_at: string;
}

export function grokTaskToWire(t: grokbot.GrokTask): GrokTaskWire {
  return {
    id: t.id, judul: t.judul, instruksi: t.instruksi, status: t.status,
    created_by: t.createdBy, pembuat_nama: t.pembuatNama, division: t.division,
    run_seq: t.runSeq, pesan_seq: t.pesanSeq, batch_seq: t.batchSeq, revisi_ke: t.revisiKe,
    hasil_versi: t.hasilVersi, hasil_diterima_versi: t.hasilDiterimaVersi,
    dimulai_pada: isoOrNull(t.dimulaiPada), hasil_siap_pada: isoOrNull(t.hasilSiapPada),
    selesai_pada: isoOrNull(t.selesaiPada), dibatalkan_pada: isoOrNull(t.dibatalkanPada),
    gagal_pada: isoOrNull(t.gagalPada), alasan_pembatalan: t.alasanPembatalan, alasan_gagal: t.alasanGagal,
    jumlah_draft: t.jumlahDraft, created_at: t.createdAt.toISOString(), updated_at: t.updatedAt.toISOString(),
  };
}

export interface GrokMessageWire {
  seq: number;
  run_id: string | null;
  batch_no: number | null;
  peran: string;
  jenis: string;
  isi: string;
  created_by: string;
  created_at: string;
}

export function grokMessageToWire(m: grokbot.GrokMessage): GrokMessageWire {
  return {
    seq: m.seq, run_id: m.runId, batch_no: m.batchNo, peran: m.peran, jenis: m.jenis,
    isi: m.isi, created_by: m.createdBy, created_at: m.createdAt.toISOString(),
  };
}

export interface GrokResultWire {
  versi: number;
  run_id: string;
  ringkasan: string;
  markdown: string;
  link_artefak: string | null;
  created_at: string;
}

export function grokResultToWire(r: grokbot.GrokResult): GrokResultWire {
  return {
    versi: r.versi, run_id: r.runId, ringkasan: r.ringkasan, markdown: r.markdown,
    link_artefak: r.linkArtefak, created_at: r.createdAt.toISOString(),
  };
}

export interface GrokRunWire {
  id: string;
  run_no: number;
  event: string;
  batch_no: number | null;
  attempt: number;
  status: string;
  lease_until: string | null;
  dispatched_at: string | null;
  dispatch_http_status: number | null;
  dispatch_error: string | null;
  started_at: string | null;
  last_heartbeat_at: string | null;
  tool_calls: number;
  finished_at: string | null;
  finish_reason: string | null;
  created_at: string;
}

export function grokRunToWire(r: grokbot.GrokRun): GrokRunWire {
  return {
    id: r.id, run_no: r.runNo, event: r.event, batch_no: r.batchNo, attempt: r.attempt, status: r.status,
    lease_until: isoOrNull(r.leaseUntil), dispatched_at: isoOrNull(r.dispatchedAt),
    dispatch_http_status: r.dispatchHttpStatus, dispatch_error: r.dispatchError,
    started_at: isoOrNull(r.startedAt), last_heartbeat_at: isoOrNull(r.lastHeartbeatAt),
    tool_calls: r.toolCalls, finished_at: isoOrNull(r.finishedAt), finish_reason: r.finishReason,
    created_at: r.createdAt.toISOString(),
  };
}

export interface GrokDraftWire {
  id: number;
  isi: string;
  created_by: string;
  created_at: string;
  updated_at: string;
}

export function grokDraftToWire(d: grokbot.GrokDraft): GrokDraftWire {
  return { id: d.id, isi: d.isi, created_by: d.createdBy, created_at: d.createdAt.toISOString(), updated_at: d.updatedAt.toISOString() };
}

export interface GrokMemberWire {
  employee_id: string;
  nama: string | null;
  added_by: string;
  created_at: string;
}

export function grokMemberToWire(m: grokbot.GrokMember): GrokMemberWire {
  return { employee_id: m.employeeId, nama: m.nama, added_by: m.addedBy, created_at: m.createdAt.toISOString() };
}

export interface GrokTaskDetailWire {
  task: GrokTaskWire;
  links: { urutan: number; url: string; label: string }[];
  members: GrokMemberWire[];
  results: GrokResultWire[];
  runs: GrokRunWire[];
  izin: { tulis_catatan: boolean; kirim_feedback: boolean; terima: boolean; batal: boolean; kelola_kolaborator: boolean };
}

export function grokTaskDetailToWire(d: grokbot.GrokTaskDetail): GrokTaskDetailWire {
  return {
    task: grokTaskToWire(d.task),
    links: d.links.map((l) => ({ urutan: l.urutan, url: l.url, label: l.label })),
    members: d.members.map(grokMemberToWire),
    results: d.results.map(grokResultToWire),
    runs: d.runs.map(grokRunToWire),
    izin: {
      tulis_catatan: d.izin.tulisCatatan, kirim_feedback: d.izin.kirimFeedback, terima: d.izin.terima,
      batal: d.izin.batal, kelola_kolaborator: d.izin.kelolaKolaborator,
    },
  };
}

/** Hasil tool `grok_task_get` (plan §10b) — bentuk wire untuk Bot. */
export function grokToolGetToWire(g: grokbot.ToolGetResult): Record<string, unknown> {
  return {
    task_id: g.taskId, status: g.status, judul: g.judul, instruksi: g.instruksi, revisi_ke: g.revisiKe,
    batch_terakhir: g.batchTerakhir,
    link_referensi: g.linkReferensi.map((l) => ({ urutan: l.urutan, url: l.url, label: l.label })),
    pesan: g.pesan.map((m) => ({
      seq: m.seq, peran: m.peran, jenis: m.jenis, batch_no: m.batchNo, isi: m.isi, dibuat_pada: m.createdAt.toISOString(),
    })),
    hasil_terakhir: g.hasilTerakhir ? grokResultToWire(g.hasilTerakhir) : null,
    pesan_seq_terakhir: g.pesanSeqTerakhir,
  };
}

export function grokToolPostToWire(r: grokbot.ToolPostResult): Record<string, unknown> {
  return { seq: r.seq, duplikat: r.duplikat, status_tugas: r.statusTugas, run_selesai: r.runSelesai };
}

export function grokToolSubmitToWire(r: grokbot.ToolSubmitResult): Record<string, unknown> {
  return { versi: r.versi, duplikat: r.duplikat, status_tugas: r.statusTugas, run_selesai: r.runSelesai };
}

export interface GrokQueueStatusWire {
  aktif: boolean;
  webhook_dikonfigurasi: boolean;
  mcp_dikonfigurasi: boolean;
  antre: number;
  inflight: number;
  gagal_kirim: number;
  stuck_24j: number;
  gagal_24j: number;
  usia_run_tertua_detik: number | null;
  tick_terakhir: string | null;
}

export function grokQueueStatusToWire(
  s: grokbot.QueueStatus, flags: { aktif: boolean; webhook: boolean; mcp: boolean },
): GrokQueueStatusWire {
  return {
    aktif: flags.aktif, webhook_dikonfigurasi: flags.webhook, mcp_dikonfigurasi: flags.mcp,
    antre: s.antre, inflight: s.inflight, gagal_kirim: s.gagalKirim, stuck_24j: s.stuck24j, gagal_24j: s.gagal24j,
    usia_run_tertua_detik: s.usiaRunTertuaDetik, tick_terakhir: isoOrNull(s.tickTerakhir),
  };
}

// ===========================================================================
// Template pertanyaan Interview per jenis jasa (2026-11-19) — interview-template.ts
// ===========================================================================

/** interviewTemplate.Pertanyaan as web-internal's `InterviewPertanyaan` expects it. */
export interface InterviewPertanyaanWire {
  id: number;
  master_service_id: string;
  section: string;
  field_key: string;
  label: string;
  tipe: string;
  hint: string | null;
  urutan: number;
  aktif: boolean;
  terkunci: boolean;
  scored: boolean;
  updated_at: string;
  updated_by: string;
}

export function interviewPertanyaanToWire(p: interviewTemplate.Pertanyaan): InterviewPertanyaanWire {
  return {
    id: p.id,
    master_service_id: p.masterServiceId,
    section: p.section,
    field_key: p.fieldKey,
    label: p.label,
    tipe: p.tipe,
    hint: p.hint ?? null,
    urutan: p.urutan,
    aktif: p.aktif,
    terkunci: p.terkunci,
    scored: p.scored,
    updated_at: p.updatedAt,
    updated_by: p.updatedBy,
  };
}

/** interviewTemplate.FormGroup as web-internal's `InterviewFormGroup` expects it. */
export interface InterviewFormGroupWire {
  service_id: string;
  master_service_id: string;
  nama_layanan: string;
  utama: boolean;
  pertanyaan: InterviewPertanyaanWire[];
}

export function interviewFormGroupToWire(g: interviewTemplate.FormGroup): InterviewFormGroupWire {
  return {
    service_id: g.serviceId,
    master_service_id: g.masterServiceId,
    nama_layanan: g.namaLayanan,
    utama: g.utama,
    pertanyaan: g.pertanyaan.map(interviewPertanyaanToWire),
  };
}

/**
 * Bentuk wire `GET /me` / `POST /auth/login` (cabang karyawan).
 *
 * Empat kunci role lama sudah satu kata sehingga `auth.getMe` dulu dikirim apa
 * adanya. Layered `sales_admin` (DECISIONS 2026-11-24) adalah kunci DUA kata,
 * jadi mulai di sini role diterjemahkan eksplisit — dan `sales_admin` SELALU
 * dikirim (false bila tidak dipegang), bukan dihilangkan (CLAUDE.md: kunci
 * yang hilang lebih berbahaya daripada null).
 */
export interface MeEmployeeWire {
  employee_id: string;
  nama: string;
  email: string;
  divisi: string;
  jabatan: string;
  /** Linked to Jarvis/HRIS — the shell hides "Ganti Password" (2026-12-15). */
  hris_connected: boolean;
}

export interface MeRoleWire {
  division: string;
  level: string;
  od: boolean;
  director: boolean;
  sales_admin: boolean;
  /** Divisi SPV tambahan (2026-12-16); `[]` bila tidak ada — dikirim eksplisit. */
  spv_divisi_tambahan: string[];
}

export interface MeWire {
  employee: MeEmployeeWire;
  role: MeRoleWire;
}

export function meToWire(me: auth.Me): MeWire {
  return {
    employee: {
      employee_id: me.employee.employee_id,
      nama: me.employee.nama,
      email: me.employee.email,
      divisi: me.employee.divisi,
      jabatan: me.employee.jabatan,
      hris_connected: me.employee.hris_connected === true,
    },
    role: {
      division: me.role.division,
      level: me.role.level,
      od: me.role.od,
      director: me.role.director,
      sales_admin: me.role.salesAdmin === true,
      spv_divisi_tambahan: [...(me.role.spvDivisiTambahan ?? [])],
    },
  };
}

// ---------------------------------------------------------------------------
// Payment History per klien (Yulianti 2026-11-25) — pengganti panel Payment
// Intent. Mirrors web-internal `payment-history.ts`.
// ---------------------------------------------------------------------------

/** One row — web-internal's `PaymentHistoryRow`. Every key always present (null, never omitted). */
export interface PaymentHistoryRowWire {
  key: string;
  tanggal: string;
  jenis: string;
  sales_pic_id: string | null;
  sales_pic_nama: string | null;
  nominal: string | null;
  status: string;
  /** 'cdps' | 'msdps' — 'msdps' = atestasi Bridge MEAGO, read-only, tidak dihitung di ringkasan. */
  sumber: string;
  transaction_id: string | null;
  installment_id: string | null;
  skema: string | null;
  penyesuaian_id: string | null;
  catatan: string | null;
  bukti: string | null;
  alasan_tolak: string | null;
  diinput_oleh: string | null;
  diputus_oleh: string | null;
  /** Refund layanan (2026-12-11): rujukan RFD-/SVC- untuk baris refund dari Antrean Refund; null selain itu. */
  refund_id: string | null;
  refund_service_id: string | null;
  refund_service_nama: string | null;
}

/** web-internal's `PaymentHistoryRingkasan`. */
export interface PaymentHistoryRingkasanWire {
  total_pembayaran: string;
  total_refund: string;
  total_bersih: string;
}

/** GET /clients/{id}/payment-history — web-internal's `PaymentHistory`. */
export interface PaymentHistoryWire {
  client_id: string;
  ringkasan: PaymentHistoryRingkasanWire;
  rows: PaymentHistoryRowWire[];
}

export function paymentHistoryToWire(h: paymenthistory.PaymentHistory): PaymentHistoryWire {
  return {
    client_id: h.clientId,
    ringkasan: {
      total_pembayaran: h.ringkasan.totalPembayaran,
      total_refund: h.ringkasan.totalRefund,
      total_bersih: h.ringkasan.totalBersih,
    },
    rows: h.rows.map((r) => ({
      key: r.key, tanggal: r.tanggal, jenis: r.jenis,
      sales_pic_id: r.salesPicId, sales_pic_nama: r.salesPicNama,
      nominal: r.nominal, status: r.status, sumber: r.sumber,
      transaction_id: r.transactionId, installment_id: r.installmentId, skema: r.skema,
      penyesuaian_id: r.penyesuaianId, catatan: r.catatan, bukti: r.bukti,
      alasan_tolak: r.alasanTolak, diinput_oleh: r.diinputOleh, diputus_oleh: r.diputusOleh,
      refund_id: r.refundId, refund_service_id: r.refundServiceId, refund_service_nama: r.refundServiceNama,
    })),
  };
}

/** POST /clients/{id}/payment-history and /payment-adjustments/{id}/verify — web-internal's `Penyesuaian`. */
export interface PenyesuaianWire {
  id: string;
  client_id: string;
  jenis: string;
  status: string;
}

export function penyesuaianToWire(p: paymenthistory.Penyesuaian): PenyesuaianWire {
  return { id: p.id, client_id: p.clientId, jenis: p.jenis, status: p.status };
}

// ---------------------------------------------------------------------------
// Refund layanan (Yulianti 2026-12-06, keputusan 2026-12-11 `refund-layanan`)
// ---------------------------------------------------------------------------

/** One RFD- row — Antrean Refund, Delivery Klien badge, detail Verifikasi Refund. */
export interface RefundWire {
  id: string;
  client_id: string;
  client_toko: string | null;
  service_id: string;
  service_nama: string;
  service_status: string;
  service_status_awal: string;
  nilai_layanan: string;
  transaction_id: string | null;
  sales_pic_id: string | null;
  sales_pic_nama: string | null;
  status: string;
  alasan: string;
  requested_amount: string;
  requested_by: string;
  requested_by_nama: string | null;
  requested_at: string;
  approved_amount: string | null;
  refund_date: string | null;
  client_bank_account: string | null;
  transfer_proof_url: string | null;
  finance_note: string | null;
  decided_by: string | null;
  decided_by_nama: string | null;
  decided_at: string | null;
  payment_adjustment_id: string | null;
}

export function refundToWire(r: refund.RefundRequest): RefundWire {
  return {
    id: r.id, client_id: r.clientId, client_toko: r.clientToko, service_id: r.serviceId,
    service_nama: r.serviceNama, service_status: r.serviceStatus, service_status_awal: r.serviceStatusAwal,
    nilai_layanan: r.nilaiLayanan, transaction_id: r.transactionId, sales_pic_id: r.salesPicId,
    sales_pic_nama: r.salesPicNama, status: r.status, alasan: r.alasan, requested_amount: r.requestedAmount,
    requested_by: r.requestedBy, requested_by_nama: r.requestedByNama, requested_at: r.requestedAt.toISOString(),
    approved_amount: r.approvedAmount, refund_date: r.refundDate, client_bank_account: r.clientBankAccount,
    transfer_proof_url: r.transferProofUrl, finance_note: r.financeNote, decided_by: r.decidedBy,
    decided_by_nama: r.decidedByNama, decided_at: r.decidedAt === null ? null : r.decidedAt.toISOString(),
    payment_adjustment_id: r.paymentAdjustmentId,
  };
}

export interface RefundDetailWire extends RefundWire {
  maksimal_refund: string;
  boleh_diputus: boolean;
}

export function refundDetailToWire(r: refund.RefundDetail): RefundDetailWire {
  return { ...refundToWire(r), maksimal_refund: r.maksimalRefund, boleh_diputus: r.bolehDiputus };
}

/** POST /services/{id}/refund, /finance/refunds/{id}/approve|reject. */
export interface RefundResultWire {
  id: string;
  status: string;
  service_id: string;
  service_status: string;
  payment_adjustment_id: string | null;
  voided_briefs: string[];
  skipped_approved_briefs: string[];
}

export function refundResultToWire(r: refund.RefundMutationResult): RefundResultWire {
  return {
    id: r.id, status: r.status, service_id: r.serviceId, service_status: r.serviceStatus,
    payment_adjustment_id: r.paymentAdjustmentId, voided_briefs: r.voidedBriefs,
    skipped_approved_briefs: r.skippedApprovedBriefs,
  };
}

// ---------------------------------------------------------------------------
// Draft Kontrak (SPK) Otomatis — keputusan 2026-12-15. Setiap kunci dikirim
// eksplisit (null, bukan hilang) supaya halaman tidak blank (kelas O43).
// ---------------------------------------------------------------------------

const ktrIso = (d: Date | null): string | null => (d === null ? null : d.toISOString());

export interface KontrakTerminWire {
  nominal: string | null;
  persen: string | null;
  jatuh_tempo: string | null;
}

export interface KontrakDataWire {
  attempt_id: string;
  client_id: string | null;
  nama_klien_legal: string | null;
  bentuk_usaha: string | null;
  nama_usaha: string | null;
  alamat: string | null;
  nib: string | null;
  npwp: string | null;
  nik: string | null;
  wakil_nama: string | null;
  wakil_jabatan: string | null;
  kanal_email: string | null;
  kanal_whatsapp: string | null;
  narahubung_nama: string | null;
  narahubung_jabatan: string | null;
  skema_bayar: string | null;
  termin: KontrakTerminWire[];
  skema_komisi: string | null;
  komisi_persen: string | null;
  baseline_nominal: string | null;
  baseline_periode: string | null;
  tanpa_binding: boolean;
  durasi_paket_hari: number | null;
  talangan_persen: string | null;
  penanda_tangan_direksi: boolean;
  penanda_tangan_nama: string;
  penanda_tangan_jabatan: string;
  surat_kuasa_nomor: string | null;
  surat_kuasa_tanggal: string | null;
  tanggal_ttd: string | null;
  updated_by: string | null;
  updated_at: string | null;
}

const terminToWire = (t: kontrak.TerminData): KontrakTerminWire => ({
  nominal: t.nominal, persen: t.persen, jatuh_tempo: t.jatuhTempo,
});

export function kontrakDataToWire(d: kontrak.KontrakData): KontrakDataWire {
  return {
    attempt_id: d.attemptId, client_id: d.clientId, nama_klien_legal: d.namaKlienLegal, bentuk_usaha: d.bentukUsaha,
    nama_usaha: d.namaUsaha, alamat: d.alamat, nib: d.nib, npwp: d.npwp, nik: d.nik, wakil_nama: d.wakilNama,
    wakil_jabatan: d.wakilJabatan, kanal_email: d.kanalEmail, kanal_whatsapp: d.kanalWhatsapp,
    narahubung_nama: d.narahubungNama, narahubung_jabatan: d.narahubungJabatan, skema_bayar: d.skemaBayar,
    termin: d.termin.map(terminToWire), skema_komisi: d.skemaKomisi, komisi_persen: d.komisiPersen,
    baseline_nominal: d.baselineNominal, baseline_periode: d.baselinePeriode, tanpa_binding: d.tanpaBinding,
    durasi_paket_hari: d.durasiPaketHari, talangan_persen: d.talanganPersen,
    penanda_tangan_direksi: d.penandaTanganDireksi, penanda_tangan_nama: d.penandaTanganNama,
    penanda_tangan_jabatan: d.penandaTanganJabatan, surat_kuasa_nomor: d.suratKuasaNomor,
    surat_kuasa_tanggal: d.suratKuasaTanggal, tanggal_ttd: d.tanggalTtd, updated_by: d.updatedBy,
    updated_at: ktrIso(d.updatedAt),
  };
}

/** Body PUT Data Kontrak (snake_case) → input domain. Kunci yang tidak dikirim = tidak diubah. */
export function kontrakDataFromWire(b: Record<string, unknown>): kontrak.KontrakDataInput {
  const out: Record<string, unknown> = {};
  const peta: [string, string][] = [
    ['nama_klien_legal', 'namaKlienLegal'], ['bentuk_usaha', 'bentukUsaha'], ['nama_usaha', 'namaUsaha'],
    ['alamat', 'alamat'], ['nib', 'nib'], ['npwp', 'npwp'], ['nik', 'nik'], ['wakil_nama', 'wakilNama'],
    ['wakil_jabatan', 'wakilJabatan'], ['kanal_email', 'kanalEmail'], ['kanal_whatsapp', 'kanalWhatsapp'],
    ['narahubung_nama', 'narahubungNama'], ['narahubung_jabatan', 'narahubungJabatan'], ['skema_bayar', 'skemaBayar'],
    ['skema_komisi', 'skemaKomisi'], ['komisi_persen', 'komisiPersen'], ['baseline_nominal', 'baselineNominal'],
    ['baseline_periode', 'baselinePeriode'], ['tanpa_binding', 'tanpaBinding'], ['durasi_paket_hari', 'durasiPaketHari'],
    ['talangan_persen', 'talanganPersen'], ['penanda_tangan_direksi', 'penandaTanganDireksi'],
    ['penanda_tangan_nama', 'penandaTanganNama'], ['penanda_tangan_jabatan', 'penandaTanganJabatan'],
    ['surat_kuasa_nomor', 'suratKuasaNomor'], ['surat_kuasa_tanggal', 'suratKuasaTanggal'], ['tanggal_ttd', 'tanggalTtd'],
  ];
  for (const [w, d] of peta) if (w in b) out[d] = b[w];
  if (Array.isArray(b.termin)) {
    out.termin = (b.termin as Record<string, unknown>[]).map((t) => ({
      nominal: (t?.nominal ?? null) as string | null, persen: (t?.persen ?? null) as string | null,
      jatuhTempo: (t?.jatuh_tempo ?? null) as string | null,
    }));
  }
  return out as kontrak.KontrakDataInput;
}

export interface KontrakCakupanWire {
  master_service_id: string;
  nama: string;
  platform: string;
  harga: string;
}

export interface KontrakDraftWire {
  id: string;
  attempt_id: string;
  client_id: string | null;
  varian: string;
  kode_paket: string | null;
  status: string;
  nomor_spk: string | null;
  versi_aktif: number;
  flag_kuning: boolean;
  nilai_biaya_jasa: string | null;
  sumber: string;
  gagal_pesan: string | null;
  cakupan: KontrakCakupanWire[];
  final_oleh: string | null;
  final_pada: string | null;
  created_at: string;
  updated_at: string;
}

export function kontrakDraftToWire(d: kontrak.DraftView): KontrakDraftWire {
  return {
    id: d.id, attempt_id: d.attemptId, client_id: d.clientId, varian: d.varian, kode_paket: d.kodePaket,
    status: d.status, nomor_spk: d.nomorSpk, versi_aktif: d.versiAktif, flag_kuning: d.flagKuning, nilai_biaya_jasa: d.nilaiBiayaJasa,
    sumber: d.sumber, gagal_pesan: d.gagalPesan,
    cakupan: d.cakupan.map((c) => ({ master_service_id: c.masterServiceId, nama: c.nama, platform: c.platform, harga: c.harga })),
    final_oleh: d.finalOleh, final_pada: ktrIso(d.finalPada), created_at: d.createdAt.toISOString(),
    updated_at: d.updatedAt.toISOString(),
  };
}

export interface KontrakKurungSikuWire {
  bagian: string;
  label: string;
  teks: string;
}

export interface KontrakRingkasanWire {
  dokumen: string;
  nama_layanan: string;
  modul: string;
  sudah_diisi: string[];
  masih_kosong: KontrakKurungSikuWire[];
  non_standar: string[];
  penyimpangan_f: string;
  peringatan: string[];
  sebelum_kirim: string[];
  kartu_varian: string[];
  petunjuk_internal: string[];
  kuning_belum_disetujui: boolean;
  ada_kuning: boolean;
}

export interface KontrakVersiWire {
  no_versi: number;
  alasan: string;
  final: boolean;
  dibuat_oleh: string;
  dibuat_pada: string;
  ukuran_bytes: number;
  jumlah_kurung_siku: number;
}

export interface KontrakPenyimpanganWire {
  id: string;
  jenis: string;
  kategori: string;
  teks: string;
  dibuat_oleh: string;
  dibuat_nama: string | null;
  dibuat_pada: string;
  disetujui_oleh: string | null;
  disetujui_nama: string | null;
  disetujui_pada: string | null;
}

export interface KontrakDraftDetailWire extends KontrakDraftWire {
  versi: KontrakVersiWire[];
  penyimpangan: KontrakPenyimpanganWire[];
  ringkasan: KontrakRingkasanWire | null;
  pratinjau_html: string | null;
  data_berubah: boolean;
  template_berubah: boolean;
  boleh_tulis: boolean;
  boleh_final: boolean;
  boleh_setujui_kuning: boolean;
  aksi: string[];
  sales_head_diatur: boolean;
  paket: KontrakPaketRingkasWire | null;
  isian_def: KontrakIsianDefWire[];
  /** Nilai isian paket tervalidasi; kunci = `isian_def[].key`, null = kosong (kurung siku). */
  isian_paket: Record<string, string | null>;
  isian_wajib_kosong: string[];
  pilihan_paket: KontrakPaketRingkasWire[];
  paket_disarankan: string[];
  template_beku: string | null;
}

export interface KontrakPaketRingkasWire {
  kode_paket: string;
  kode_template: string;
  nama_paket: string;
  status: string;
  modul_a: string;
  modul_b: string;
  modul_c: string;
  durasi_default_hari: number | null;
}

export interface KontrakIsianDefWire {
  key: string;
  urutan: number;
  label: string;
  tipe: string;
  nilai_default: string | null;
  opsi: string[] | null;
  arah_pelindung: string;
  satuan: string | null;
  petunjuk: string | null;
  wajib_jika: string | null;
  lembar_data: string | null;
}

const paketRingkasToWire = (p: kontrak.PaketRingkas): KontrakPaketRingkasWire => ({
  kode_paket: p.kodePaket, kode_template: p.kodeTemplate, nama_paket: p.namaPaket, status: p.status,
  modul_a: p.modulA, modul_b: p.modulB, modul_c: p.modulC, durasi_default_hari: p.durasiDefaultHari,
});

const isianDefToWire = (d: kontrak.PaketKatalog['isian'][number]): KontrakIsianDefWire => ({
  key: d.key, urutan: d.urutan, label: d.label, tipe: d.tipe, nilai_default: d.nilaiDefault, opsi: d.opsi,
  arah_pelindung: d.arahPelindung, satuan: d.satuan, petunjuk: d.petunjuk, wajib_jika: d.wajibJika,
  lembar_data: d.lembarData,
});

export function kontrakDraftDetailToWire(d: kontrak.DraftDetail): KontrakDraftDetailWire {
  const r = d.ringkasan;
  return {
    ...kontrakDraftToWire(d),
    versi: d.versi.map((v) => ({
      no_versi: v.noVersi, alasan: v.alasan, final: v.final, dibuat_oleh: v.dibuatOleh,
      dibuat_pada: v.dibuatPada.toISOString(), ukuran_bytes: v.ukuranBytes, jumlah_kurung_siku: v.jumlahKurungSiku,
    })),
    penyimpangan: d.penyimpangan.map((p) => ({
      id: p.id, jenis: p.jenis, kategori: p.kategori, teks: p.teks, dibuat_oleh: p.dibuatOleh, dibuat_nama: p.dibuatNama,
      dibuat_pada: p.dibuatPada.toISOString(), disetujui_oleh: p.disetujuiOleh, disetujui_nama: p.disetujuiNama,
      disetujui_pada: ktrIso(p.disetujuiPada),
    })),
    ringkasan: r === null ? null : {
      dokumen: r.dokumen, nama_layanan: r.namaLayanan, modul: r.modul, sudah_diisi: r.sudahDiisi,
      masih_kosong: r.masihKosong.map((m) => ({ bagian: m.bagian, label: m.label, teks: m.teks })),
      non_standar: r.nonStandar, penyimpangan_f: r.penyimpanganF, peringatan: r.peringatan,
      sebelum_kirim: r.sebelumKirim, kartu_varian: r.kartuVarian, petunjuk_internal: r.petunjukInternal,
      kuning_belum_disetujui: r.kuningBelumDisetujui, ada_kuning: r.adaKuning,
    },
    pratinjau_html: d.pratinjauHtml, data_berubah: d.dataBerubah, template_berubah: d.templateBerubah,
    boleh_tulis: d.bolehTulis, boleh_final: d.bolehFinal, boleh_setujui_kuning: d.bolehSetujuiKuning, aksi: d.aksi,
    sales_head_diatur: d.salesHeadDiatur,
    paket: d.paket === null ? null : paketRingkasToWire(d.paket),
    isian_def: d.isianDef.map(isianDefToWire),
    isian_paket: Object.fromEntries(d.isianDef.map((x) => [x.key, d.isianPaket[x.key] ?? null])),
    isian_wajib_kosong: d.isianWajibKosong,
    pilihan_paket: d.pilihanPaket.map(paketRingkasToWire),
    paket_disarankan: d.paketDisarankan,
    template_beku: d.templateBeku,
  };
}

export interface KontrakSaranWire {
  nama_toko: string | null;
  kota: string | null;
  nama_pic: string | null;
  email: string | null;
  whatsapp: string | null;
  gmv_baseline_qualified: string | null;
  termin_dari_closing: KontrakTerminWire[] | null;
  skema_bayar_closing: string | null;
}

export interface KontrakKelengkapanWire {
  varian: string;
  kode_paket: string | null;
  kandidat: string[];
  lengkap: boolean;
  kurang: string[];
}

export interface KontrakFinalTerbaruWire {
  id: string;
  nomor_spk: string;
  skema_bayar: string | null;
}

export interface KontrakPanelWire {
  attempt_id: string;
  attempt_status: string;
  client_id: string | null;
  data: KontrakDataWire | null;
  saran: KontrakSaranWire | null;
  kelengkapan: KontrakKelengkapanWire[];
  draft: KontrakDraftWire[];
  layanan_tanpa_peta: string[];
  pesan_tanpa_peta: string | null;
  layanan: KontrakLayananWire[];
  pesan_meago: string | null;
  pesan_msa_sow: string | null;
  paket_tersedia: KontrakPaketRingkasWire[];
  boleh_tulis: boolean;
  boleh_baca_data: boolean;
  sales_head_diatur: boolean;
  final_terbaru: KontrakFinalTerbaruWire | null;
}

export interface KontrakLayananWire {
  master_service_id: string;
  nama: string;
  platform: string;
  harga: string;
  kandidat: string[];
  pilihan: { kode_paket: string | null; msa_sow: boolean } | null;
  status: string;
  varian: string | null;
}

export function kontrakPanelToWire(p: kontrak.PanelKontrak): KontrakPanelWire {
  const s = p.saran;
  return {
    attempt_id: p.attemptId, attempt_status: p.attemptStatus, client_id: p.clientId,
    data: p.data === null ? null : kontrakDataToWire(p.data),
    saran: s === null ? null : {
      nama_toko: s.namaToko, kota: s.kota, nama_pic: s.namaPic, email: s.email, whatsapp: s.whatsapp,
      gmv_baseline_qualified: s.gmvBaselineQualified,
      termin_dari_closing: s.terminDariClosing === null ? null : s.terminDariClosing.map(terminToWire),
      skema_bayar_closing: s.skemaBayarClosing,
    },
    kelengkapan: p.kelengkapan.map((x) => ({
      varian: x.varian, kode_paket: x.kodePaket, kandidat: x.kandidat, lengkap: x.lengkap, kurang: x.kurang,
    })),
    draft: p.draft.map(kontrakDraftToWire), layanan_tanpa_peta: p.layananTanpaPeta, pesan_tanpa_peta: p.pesanTanpaPeta,
    layanan: p.layanan.map((l) => ({
      master_service_id: l.masterServiceId, nama: l.nama, platform: l.platform, harga: l.harga, kandidat: l.kandidat,
      pilihan: l.pilihan === null ? null : { kode_paket: l.pilihan.kodePaket, msa_sow: l.pilihan.msaSow },
      status: l.status, varian: l.varian,
    })),
    pesan_meago: p.pesanMeago, pesan_msa_sow: p.pesanMsaSow, paket_tersedia: p.paketTersedia.map(paketRingkasToWire),
    boleh_tulis: p.bolehTulis, boleh_baca_data: p.bolehBacaData, sales_head_diatur: p.salesHeadDiatur,
    final_terbaru: p.finalTerbaru === null ? null : {
      id: p.finalTerbaru.id, nomor_spk: p.finalTerbaru.nomorSpk, skema_bayar: p.finalTerbaru.skemaBayar,
    },
  };
}

export interface KontrakPetaLayananWire {
  master_service_id: string;
  nama: string;
  aktif: boolean;
  kandidat: string[];
  status: string;
  mirip_nama: string | null;
}

export interface KontrakPetaWire {
  layanan: KontrakPetaLayananWire[];
  peta_tanpa_layanan: { nama_jasa: string; kode_paket: string[] }[];
}

export function kontrakPetaToWire(r: kontrak.LaporanPeta): KontrakPetaWire {
  return {
    layanan: r.layanan.map((l) => ({
      master_service_id: l.masterServiceId, nama: l.nama, aktif: l.aktif, kandidat: l.kandidat, status: l.status,
      mirip_nama: l.miripNama,
    })),
    peta_tanpa_layanan: r.petaTanpaLayanan.map((x) => ({ nama_jasa: x.namaJasa, kode_paket: x.kodePaket })),
  };
}

export interface KontrakPaketKatalogWire extends KontrakPaketRingkasWire {
  aktif: boolean;
  boleh_dipilih: boolean;
  isian: KontrakIsianDefWire[];
  nama_jasa: string[];
}

export function kontrakPaketKatalogToWire(p: kontrak.PaketKatalogView): KontrakPaketKatalogWire {
  return {
    ...paketRingkasToWire(p), aktif: p.aktif, boleh_dipilih: p.bolehDipilih, isian: p.isian.map(isianDefToWire),
    nama_jasa: p.namaJasa,
  };
}

// ---------------------------------------------------------------------------
// M23 Master Deck AM (PRD docs/prd/CDPS_Module23_Master_Deck_AM.md §6). Dokumen
// deck (`cdps.masterdeck.v1`) TIDAK dikirim lewat JSON: layar menampilkannya
// sebagai HTML dari `/master-deck/{id}/html`, dan menyunting lewat daftar
// operasi. Yang dikirim di sini hanya identitas deck + hitungan status per slide.
// ---------------------------------------------------------------------------

export interface MasterDeckWire {
  id: string;
  client_id: string;
  client_platform_id: number;
  klien_nama: string;
  platform: string;
  mode: string;
  periode_mulai: string;
  periode_selesai: string;
  revisi: number;
  data_disegarkan_pada: string;
  created_by: string;
  created_at: string;
  updated_by: string;
  updated_at: string;
  boleh_sunting: boolean;
}

/** Jumlah bidang teks per status asal-usul. */
export interface MasterDeckHitungWire {
  data: number;
  usulan: number;
  contoh: number;
  perlu_data: number;
  isian: number;
  /** Usulan AI yang belum ditinjau AM (M23 §4.4). */
  usulan_ai: number;
}

export interface MasterDeckSlideWire extends MasterDeckHitungWire {
  kunci: string;
  nomor: string;
  judul: string;
  tampil: boolean;
  dalam_mode: boolean;
  panduan: string;
}

export interface MasterDeckDetailWire extends MasterDeckWire {
  slide: MasterDeckSlideWire[];
  total: MasterDeckHitungWire;
}

export interface MasterDeckSlideHtmlWire {
  kunci: string;
  html: string;
}

export interface MasterDeckSuntingWire {
  deck: MasterDeckDetailWire;
  slide_html: MasterDeckSlideHtmlWire[];
  muat_ulang: boolean;
}

export function masterDeckToWire(d: masterdeck.MasterDeckRingkas): MasterDeckWire {
  return {
    id: d.id, client_id: d.clientId, client_platform_id: d.clientPlatformId, klien_nama: d.klienNama, platform: d.platform,
    mode: d.mode, periode_mulai: d.periodeMulai, periode_selesai: d.periodeSelesai, revisi: d.revisi,
    data_disegarkan_pada: d.dataDisegarkanPada, created_by: d.createdBy, created_at: d.createdAt,
    updated_by: d.updatedBy, updated_at: d.updatedAt, boleh_sunting: d.bolehSunting,
  };
}

function masterDeckHitungToWire(h: { d: number; u: number; c: number; p: number; i: number; a: number }): MasterDeckHitungWire {
  return { data: h.d, usulan: h.u, contoh: h.c, perlu_data: h.p, isian: h.i, usulan_ai: h.a };
}

export function masterDeckDetailToWire(d: masterdeck.MasterDeckDetail): MasterDeckDetailWire {
  return {
    ...masterDeckToWire(d),
    slide: d.slide.map((s): MasterDeckSlideWire => ({
      ...masterDeckHitungToWire(s), kunci: s.kunci, nomor: s.nomor, judul: s.judul, tampil: s.tampil, dalam_mode: s.dalamMode, panduan: s.panduan,
    })),
    total: masterDeckHitungToWire(d.total),
  };
}

export function masterDeckSuntingToWire(h: masterdeck.HasilSunting): MasterDeckSuntingWire {
  return {
    deck: masterDeckDetailToWire(h.deck),
    slide_html: Object.entries(h.slideHtml).map(([kunci, html]): MasterDeckSlideHtmlWire => ({ kunci, html: html ?? '' })),
    muat_ulang: h.muatUlang,
  };
}

export interface MasterDeckSaranWire {
  lite: boolean;
  layanan: string[];
  alasan: string;
}

export function masterDeckSaranToWire(s: masterdeck.SaranDeck): MasterDeckSaranWire {
  return { lite: s.lite, layanan: s.layanan, alasan: s.alasan };
}

export interface MasterDeckAiTolakWire {
  alasan: string;
  jumlah: number;
}

/** Satu usulan AI yang ditulis + dasarnya (data/KB yang dipakai model), untuk ditinjau AM. */
export interface MasterDeckAiUsulanWire {
  path: string;
  slide: string;
  teks: string;
  dasar: string;
}

export interface MasterDeckAiRingkasWire {
  ditawarkan: number;
  diisi: number;
  /** Jumlah bidang yang ditolak saringan (lintas alasan). */
  ditolak: number;
  ditolak_per_alasan: MasterDeckAiTolakWire[];
  usulan: MasterDeckAiUsulanWire[];
  model: string;
  token_masuk: number;
  token_keluar: number;
  token_cache_baca: number;
  token_cache_tulis: number;
}

/** Hasil `POST /master-deck/{id}/isi-ai` — bentuk sunting + ringkasan kerja model. */
export interface MasterDeckIsiAiWire extends MasterDeckSuntingWire {
  ai: MasterDeckAiRingkasWire;
}

export function masterDeckIsiAiToWire(h: masterdeck.HasilIsiLlm): MasterDeckIsiAiWire {
  const per = Object.entries(h.ai.ditolak).map(([alasan, jumlah]): MasterDeckAiTolakWire => ({ alasan, jumlah: jumlah ?? 0 }));
  return {
    ...masterDeckSuntingToWire(h),
    ai: {
      ditawarkan: h.ai.ditawarkan,
      diisi: h.ai.diisi,
      ditolak: per.reduce((a, x) => a + x.jumlah, 0),
      ditolak_per_alasan: per,
      usulan: h.ai.usulan.map((u): MasterDeckAiUsulanWire => ({ path: u.path, slide: u.path.split('.')[0], teks: u.nilai, dasar: u.dasar })),
      model: h.ai.pemakaian.model,
      token_masuk: h.ai.pemakaian.tokenMasuk,
      token_keluar: h.ai.pemakaian.tokenKeluar,
      token_cache_baca: h.ai.pemakaian.tokenCacheBaca,
      token_cache_tulis: h.ai.pemakaian.tokenCacheTulis,
    },
  };
}

// ---------------------------------------------------------------------------
// Registrasi Toko Baru Klien Existing (ACC pemilik 2026-12-26)
// ---------------------------------------------------------------------------

export interface ExistingClientStoreSummaryWire {
  client_id: string;
  toko: string;
  sales_pic_id: string;
  sales_pic_name: string;
  created_at: string;
}

export interface ExistingClientLeadRowWire {
  id: string;
  lead_name: string;
  phone_number: string;
  source: string;
  created_at: string;
  stores: ExistingClientStoreSummaryWire[];
}

export interface ExistingClientOpenAttemptWire {
  id: string;
  toko: string;
  status: string;
  owner_employee_id: string;
  owner_name: string;
  created_at: string;
}

export interface ExistingClientLeadDetailWire extends ExistingClientLeadRowWire {
  open_store_attempts: ExistingClientOpenAttemptWire[];
}

export function existingClientLeadRowToWire(r: sales.ExistingClientLeadRow): ExistingClientLeadRowWire {
  return {
    id: r.id,
    lead_name: r.leadName,
    phone_number: r.phoneNumber,
    source: r.source,
    created_at: r.createdAt.toISOString(),
    stores: r.stores.map((s) => ({
      client_id: s.clientId,
      toko: s.toko,
      sales_pic_id: s.salesPicId,
      sales_pic_name: s.salesPicName,
      created_at: s.createdAt.toISOString(),
    })),
  };
}

export function existingClientLeadDetailToWire(d: sales.ExistingClientLeadDetail): ExistingClientLeadDetailWire {
  return {
    ...existingClientLeadRowToWire(d),
    open_store_attempts: d.openStoreAttempts.map((a) => ({
      id: a.id,
      toko: a.toko,
      status: a.status,
      owner_employee_id: a.ownerEmployeeId,
      owner_name: a.ownerName,
      created_at: a.createdAt.toISOString(),
    })),
  };
}

// ---------------------------------------------------------------------------
// Monitoring Laporan Klien (2026-12-29)
// ---------------------------------------------------------------------------
export interface DokumenMonitoringWire {
  id: string;
  periode_mulai: string;
  periode_selesai: string;
  selesai_pada: string;
  lite: boolean;
}

export interface BarisMonitoringWire {
  client_id: string;
  client_platform_id: number;
  klien_nama: string;
  platform: string;
  toko_penanda: string | null;
  layanan: string[];
  am_nama: string | null;
  sales_nama: string | null;
  advertiser_nama: string[];
  boleh_buka_laporan: boolean;
  weekly_report: DokumenMonitoringWire[];
  monthly_report: DokumenMonitoringWire[];
  onboarding_deck: DokumenMonitoringWire[];
  weekly_deck: DokumenMonitoringWire[];
  monthly_deck: DokumenMonitoringWire[];
}

function dokumenMonitoringToWire(d: monitoringLaporan.DokumenMonitoring): DokumenMonitoringWire {
  return { id: d.id, periode_mulai: d.periodeMulai, periode_selesai: d.periodeSelesai, selesai_pada: d.selesaiPada, lite: d.lite };
}

export function barisMonitoringToWire(b: monitoringLaporan.BarisMonitoring): BarisMonitoringWire {
  return {
    client_id: b.clientId,
    client_platform_id: b.clientPlatformId,
    klien_nama: b.klienNama,
    platform: b.platform,
    toko_penanda: b.tokoPenanda,
    layanan: b.layanan,
    am_nama: b.amNama,
    sales_nama: b.salesNama,
    advertiser_nama: b.advertiserNama,
    boleh_buka_laporan: b.bolehBukaLaporan,
    weekly_report: b.weeklyReport.map(dokumenMonitoringToWire),
    monthly_report: b.monthlyReport.map(dokumenMonitoringToWire),
    onboarding_deck: b.onboardingDeck.map(dokumenMonitoringToWire),
    weekly_deck: b.weeklyDeck.map(dokumenMonitoringToWire),
    monthly_deck: b.monthlyDeck.map(dokumenMonitoringToWire),
  };
}
