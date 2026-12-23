/**
 * Unit tests for the wire mappers (camelCase domain → snake_case FE contract).
 * No DB, no Next — pure shape translation.
 */
import { describe, expect, it } from 'vitest';
import type { account, admin, ads, audit, auth, campaign, client, creative, demo, finance, kol, leads, livestream, marketing, msl, notification, sales, task, vendor } from '@cdps/domain';
import {
  adminEmployeeToWire,
  vendorAccountToWire,
  attemptDetailToWire,
  attemptRowToWire,
  demoTaskDetailToWire,
  demoTaskToWire,
  financeScanResultToWire,
  voidResultToWire,
  amWorkloadToWire,
  assetToWire,
  assignmentToWire,
  attemptStubToWire,
  blockRequestToWire,
  briefToWire,
  transactionToWire,
  campaignRollupToWire,
  complaintToWire,
  intakeClientToWire,
  intakeAdvertiserAssignmentToWire,
  intakeKolAssignmentToWire,
  marketingCampaignToWire,
  marketingMetricsToWire,
  performanceRecordToWire,
  leadDetailToWire,
  leadRowToWire,
  leadStubToWire,
  bookingToWire,
  campaignToWire,
  creatorListToWire,
  inboxToWire,
  clientDetailToWire,
  clientListRowToWire,
  credentialInfoToWire,
  layeredRoleToWire,
  roleMappingToWire,
  masterServiceToWire,
  metricEntryToWire,
  metricsToWire,
  notificationToWire,
  optimizationToWire,
  pendingBlockRequestToWire,
  poolRowToWire,
  quoteToWire,
  sessionToWire,
  strategyRequirementToWire,
  strategyToWire,
  toAssetInput,
  toBriefInput,
  toComplaintInput,
  toStrategyInput,
  assignmentSummaryFromWire,
  planGateToWire,
  strategiFieldVisibilityToWire,
} from './wire';

describe('masterServiceToWire', () => {
  it('maps every ServiceView field to its snake_case wire key', () => {
    const view: msl.ServiceView = {
      id: 'SVC-202607-0001',
      name: 'Meta Ads Management',
      standardPrice: '5000000',
      commissionRule: '10% of standard price',
      category: 'Ads',
      unit: 'bulan',
      minQty: '1',
      pricingMode: 'fixed',
      applyPPN: true,
      frequency: 'monthly',
      priceNote: 'per campaign',
      description: 'Full-funnel Meta ads',
      active: true,
      requiresStrategyPlan: false,
      planTier: 'ditentukan_am',
      durasiBulan: 6,
      qtyMenambah: 'durasi',
      pengakuan: 'per_periode',
      durasiOptions: [],
      versionNo: 3,
      effectiveFrom: '2026-07-01',
    };
    expect(masterServiceToWire(view)).toEqual({
      id: 'SVC-202607-0001',
      name: 'Meta Ads Management',
      standard_price: '5000000',
      commission_rule: '10% of standard price',
      category: 'Ads',
      unit: 'bulan',
      min_qty: '1',
      pricing_mode: 'fixed',
      apply_ppn: true,
      frequency: 'monthly',
      price_note: 'per campaign',
      description: 'Full-funnel Meta ads',
      active: true,
      requires_strategy_plan: false,
      plan_tier: 'ditentukan_am',
      durasi_bulan: 6,
      qty_menambah: 'durasi',
      pengakuan: 'per_periode',
      durasi_options: [],
      version_no: 3,
      effective_from: '2026-07-01',
    });
  });
});

describe('leads wire mappers', () => {
  it('leadStubToWire maps Lead → snake_case LeadStub', () => {
    const lead: leads.Lead = {
      id: 'LEAD-202607-0001', leadName: 'ABC Media', phoneNumber: '0812',
      email: 'a@b.c', source: 'Scouting', recordStatus: '[Pool]',
    };
    expect(leadStubToWire(lead)).toEqual({
      id: 'LEAD-202607-0001', lead_name: 'ABC Media', phone_number: '0812',
      source: 'Scouting', record_status: '[Pool]',
    });
  });

  it('attemptStubToWire maps Attempt (owner → owner_employee_id)', () => {
    const attempt: leads.Attempt = {
      id: 'PRSP-202607-0001', leadId: 'LEAD-202607-0001', owner: 'EMP-1', status: 'New Lead',
    };
    expect(attemptStubToWire(attempt)).toEqual({
      id: 'PRSP-202607-0001', lead_id: 'LEAD-202607-0001', owner_employee_id: 'EMP-1', status: 'New Lead',
    });
  });

  it('poolRowToWire maps PoolBoardRow with an ISO created_at', () => {
    const row: leads.PoolBoardRow = {
      id: 'LEAD-1', leadName: 'X', phoneNumber: '08', source: 'Scouting',
      originCampaignId: null, createdAt: new Date('2026-07-01T00:00:00.000Z'),
      stale: true, openAttemptCount: 2, myOpenAttempt: false, websiteLead: true,
    };
    expect(poolRowToWire(row)).toEqual({
      id: 'LEAD-1', lead_name: 'X', phone_number: '08', source: 'Scouting',
      origin_campaign_id: null, created_at: '2026-07-01T00:00:00.000Z',
      stale: true, open_attempt_count: 2, my_open_attempt: false,
      // WEBSITE-LEAD: badge — boolean eksplisit, tidak pernah dihilangkan.
      website_lead: true,
    });
  });

  it('leadRowToWire maps LeadsDbRow (nullable campaign ids + ISO date)', () => {
    const row: leads.LeadsDbRow = {
      id: 'LEAD-1', leadName: 'X', phoneNumber: '08', email: null, source: 'Scouting',
      originDivision: 'Sales', originCampaignId: 'CMP-1', lastTouchCampaignId: null,
      recordStatus: 'active', winningAttemptId: null,
      createdAt: new Date('2026-07-01T00:00:00.000Z'), openAttemptCount: 1,
      registeredByMe: true, claimedByMe: false,
      createdBy: 'EMP-1', createdByNama: 'Budi', websiteLead: false,
    };
    expect(leadRowToWire(row)).toEqual({
      id: 'LEAD-1', lead_name: 'X', phone_number: '08', email: null, source: 'Scouting',
      origin_division: 'Sales', origin_campaign_id: 'CMP-1', last_touch_campaign_id: null,
      record_status: 'active', winning_attempt_id: null,
      created_at: '2026-07-01T00:00:00.000Z', open_attempt_count: 1,
      // Kolom Peran tab Lead Saya — dikirim EKSPLISIT sebagai boolean, tidak
      // pernah dihilangkan saat false (kunci hilang = kolom kosong, O43).
      registered_by_me: true, claimed_by_me: false,
      // "Didaftarkan oleh" (issue #64 / O40).
      created_by: 'EMP-1', created_by_nama: 'Budi',
      // WEBSITE-LEAD: false dikirim eksplisit (kunci hilang = badge kosong, O43).
      website_lead: false,
    });
  });

  it('leadDetailToWire maps the lead core (no rollup) + attempts', () => {
    const detail: leads.LeadDetailView = {
      lead: {
        id: 'LEAD-1', leadName: 'X', phoneNumber: '08', email: null, source: 'Scouting',
        originDivision: 'Sales', originCampaignId: null, lastTouchCampaignId: null,
        recordStatus: 'active', winningAttemptId: null, createdAt: new Date('2026-07-01T00:00:00.000Z'),
        createdBy: 'EMP-1', createdByNama: 'Budi',
      },
      attempts: [
        {
          id: 'PRSP-1', ownerEmployeeId: 'EMP-1', ownerNama: 'Budi', status: 'New Lead',
          claimedAt: new Date('2026-07-02T00:00:00.000Z'), bersamaDenganAttemptId: null,
        },
      ],
      website: null,
    };
    const wire = leadDetailToWire(detail);
    expect(wire.lead).not.toHaveProperty('open_attempt_count');
    expect(wire.lead.created_at).toBe('2026-07-01T00:00:00.000Z');
    // "Didaftarkan oleh" (issue #64 / O40) — the detail view carries it too.
    expect(wire.lead.created_by).toBe('EMP-1');
    expect(wire.lead.created_by_nama).toBe('Budi');
    expect(wire.attempts).toEqual([
      {
        id: 'PRSP-1', owner_employee_id: 'EMP-1', owner_nama: 'Budi', status: 'New Lead',
        claimed_at: '2026-07-02T00:00:00.000Z', bersama_dengan_attempt_id: null,
      },
    ]);
    // WEBSITE-LEAD: lead non-website mengirim `website: null` eksplisit.
    expect(wire.website).toBeNull();
    const web = leadDetailToWire({
      ...detail,
      website: {
        site: 'meagency.co.id', sumberForm: 'home', halamanAsal: '/', utmSource: 'instagram',
        utmMedium: null, utmCampaign: null, linkToko: '', omzet: '<100jt', layanan: '',
        hasil: 'dibuat', diterimaPada: new Date('2026-10-27T03:00:00.000Z'), kiriman: 2,
      },
    });
    expect(web.website).toEqual({
      site: 'meagency.co.id', sumber_form: 'home', halaman_asal: '/', utm_source: 'instagram',
      utm_medium: null, utm_campaign: null, link_toko: '', omzet: '<100jt', layanan: '',
      hasil: 'dibuat', diterima_pada: '2026-10-27T03:00:00.000Z', kiriman: 2,
    });
  });
});

describe('M6 account wire mappers', () => {
  it('intakeClientToWire maps IntakeClient (ISO released_to_account_at)', () => {
    const c: account.IntakeClient = {
      clientId: 'CLI-202607-0001', namaPic: 'Ibu Alpha', toko: 'Alpha Digital', kota: 'Jakarta',
      kategori: 'Fashion', serviceCount: 2,
      services: [
        { serviceId: 'SVC-202607-0001', name: 'TikTok Shop Full Management', assignedAdvertiserId: '', assignedAdvertiserNama: '' },
        { serviceId: 'SVC-202607-0002', name: 'Shopee Ads', assignedAdvertiserId: 'EMP-ADS1', assignedAdvertiserNama: 'Andi Ads' },
      ],
      releasedToAccountAt: new Date('2026-07-01T00:00:00.000Z'),
      assignedKolId: 'EMP-KOL1', assignedKolNama: 'Kiki KOL',
    };
    expect(intakeClientToWire(c)).toEqual({
      client_id: 'CLI-202607-0001', nama_pic: 'Ibu Alpha', toko: 'Alpha Digital', kota: 'Jakarta',
      kategori: 'Fashion', service_count: 2,
      services: [
        { service_id: 'SVC-202607-0001', name: 'TikTok Shop Full Management', assigned_advertiser_id: '', assigned_advertiser_nama: '' },
        { service_id: 'SVC-202607-0002', name: 'Shopee Ads', assigned_advertiser_id: 'EMP-ADS1', assigned_advertiser_nama: 'Andi Ads' },
      ],
      released_to_account_at: '2026-07-01T00:00:00.000Z',
      assigned_kol_id: 'EMP-KOL1', assigned_kol_nama: 'Kiki KOL',
    });
  });

  it('LSEB-52 intakeAdvertiserAssignmentToWire / intakeKolAssignmentToWire', () => {
    expect(intakeAdvertiserAssignmentToWire({
      clientId: 'CLI-1', briefsFilled: 1, assignedBy: 'EMP-SPV',
      assignments: [{ serviceId: 'SVC-1', previousAdvertiser: null, assignedAdvertiser: 'EMP-ADS1' }],
    })).toEqual({
      client_id: 'CLI-1', briefs_filled: 1, assigned_by: 'EMP-SPV',
      assignments: [{ service_id: 'SVC-1', previous_advertiser: null, assigned_advertiser: 'EMP-ADS1' }],
    });
    expect(intakeKolAssignmentToWire({
      clientId: 'CLI-1', previousKol: 'EMP-OLD', assignedKol: 'EMP-KOL1', briefsFilled: 0, assignedBy: 'EMP-SPV',
    })).toEqual({
      client_id: 'CLI-1', previous_kol: 'EMP-OLD', assigned_kol: 'EMP-KOL1', briefs_filled: 0, assigned_by: 'EMP-SPV',
    });
  });

  it('intakeClientToWire renders a null release timestamp as null', () => {
    const c: account.IntakeClient = {
      clientId: 'CLI-1', namaPic: 'P', toko: 'T', kota: 'K', kategori: 'F',
      serviceCount: 0, services: [], releasedToAccountAt: null, assignedKolId: '', assignedKolNama: '',
    };
    expect(intakeClientToWire(c).released_to_account_at).toBeNull();
    expect(intakeClientToWire(c).services).toEqual([]);
  });

  it('amWorkloadToWire maps AMWorkload', () => {
    const w: account.AMWorkload = {
      amEmployeeId: 'EMP-SINTA',
      activeClientCount: 2,
      clients: [
        { clientId: 'CLI-202607-0001', toko: 'Alpha Digital' },
        { clientId: 'CLI-202607-0002', toko: 'Beta Store' },
      ],
    };
    expect(amWorkloadToWire(w)).toEqual({
      am_employee_id: 'EMP-SINTA',
      active_client_count: 2,
      clients: [
        { client_id: 'CLI-202607-0001', toko: 'Alpha Digital' },
        { client_id: 'CLI-202607-0002', toko: 'Beta Store' },
      ],
    });
  });

  it('assignmentToWire omits previous_am/reason on an assign', () => {
    const a: account.Assignment = { clientId: 'CLI-1', assignedAm: 'EMP-SINTA', assignedBy: 'EMP-ALEAD' };
    expect(assignmentToWire(a)).toEqual({
      client_id: 'CLI-1', assigned_am: 'EMP-SINTA', assigned_by: 'EMP-ALEAD',
    });
  });

  it('assignmentToWire includes previous_am + reason on a reassign', () => {
    const a: account.Assignment = {
      clientId: 'CLI-1', previousAm: 'EMP-SINTA', assignedAm: 'EMP-RANI', assignedBy: 'EMP-ALEAD',
      reason: 'Sinta cuti panjang',
    };
    expect(assignmentToWire(a)).toEqual({
      client_id: 'CLI-1', previous_am: 'EMP-SINTA', assigned_am: 'EMP-RANI', assigned_by: 'EMP-ALEAD',
      reason: 'Sinta cuti panjang',
    });
  });

  it('strategyToWire maps a Strategy; omits empty approved_by/revision_notes', () => {
    const s: account.Strategy = {
      id: 'STR-202607-0001', serviceId: 'SVC-1', objective: 'grow', targetKpi: 'GMV +30%',
      targetGmv: '26000000.00', targetRoas: '5.00', targetCtr: '2.500', targetCvr: '3.100',
      clientTargetGmv: '25000000.00', gmvAdjustmentStatus: 'dalam_toleransi', gmvAdjustmentReason: null,
      gmvAdjustmentApprovedBy: null,
      divisionTasks: [{ divisi: 'Creative', jenis: 'video_seller', jumlah: '12' }],
      divisionsInvolved: ['Creative', 'Ads'], plannedBriefOutline: '12 videos', timelineStart: '2026-07-01',
      timelineEnd: '2026-08-30', status: '[Strategy Drafting]', approvedBy: '', revisionNotes: '',
      revisionCount: 0, createdBy: 'EMP-SINTA', createdAt: new Date('2026-07-01T00:00:00.000Z'),
    };
    expect(strategyToWire(s)).toEqual({
      id: 'STR-202607-0001', service_id: 'SVC-1', objective: 'grow', target_kpi: 'GMV +30%',
      target_gmv: '26000000.00', target_roas: '5.00', target_ctr: '2.500', target_cvr: '3.100',
      client_target_gmv: '25000000.00', gmv_adjustment_status: 'dalam_toleransi', gmv_adjustment_reason: null,
      gmv_adjustment_approved_by: null,
      division_tasks: [{ divisi: 'Creative', jenis: 'video_seller', jumlah: '12' }],
      divisions_involved: ['Creative', 'Ads'], planned_brief_outline: '12 videos', timeline_start: '2026-07-01',
      timeline_end: '2026-08-30', status: '[Strategy Drafting]', revision_count: 0, created_by: 'EMP-SINTA',
      created_at: '2026-07-01T00:00:00.000Z',
    });
  });

  it('strategyToWire includes approved_by/revision_notes when set', () => {
    const s: account.Strategy = {
      id: 'STR-1', serviceId: 'SVC-1', objective: 'o', targetKpi: 'k', targetGmv: null, targetRoas: null,
      targetCtr: null, targetCvr: null, clientTargetGmv: null, gmvAdjustmentStatus: 'dalam_toleransi',
      gmvAdjustmentReason: null, gmvAdjustmentApprovedBy: null, divisionTasks: [], divisionsInvolved: [],
      plannedBriefOutline: 'p', timelineStart: '2026-07-01', timelineEnd: '2026-07-02',
      status: '[Strategy Approved]', approvedBy: 'EMP-ALEAD', revisionNotes: 'fix kpi', revisionCount: 1,
      createdBy: 'EMP-SINTA', createdAt: new Date('2026-07-01T00:00:00.000Z'),
    };
    const w = strategyToWire(s);
    expect(w.approved_by).toBe('EMP-ALEAD');
    expect(w.revision_notes).toBe('fix kpi');
    expect(w.revision_count).toBe(1);
    expect(w.target_gmv).toBeNull();
    expect(w.division_tasks).toEqual([]);
  });

  it('strategyRequirementToWire maps the M6-OA-1 override outcome', () => {
    const r: account.StrategyRequirement = {
      serviceId: 'SVC-1', requiresStrategyPlan: true, pinnedRequirement: false,
      overridden: true, setBy: 'EMP-SINTA', reason: 'butuh strategi',
    };
    expect(strategyRequirementToWire(r)).toEqual({
      service_id: 'SVC-1', requires_strategy_plan: true, pinned_requires_strategy_plan: false,
      overridden: true, set_by: 'EMP-SINTA', reason: 'butuh strategi',
    });
  });

  it('toStrategyInput maps snake_case body → camelCase StrategyInput (defaults)', () => {
    expect(toStrategyInput({ objective: 'o', target_kpi: 'k', divisions_involved: ['Ads'] })).toEqual({
      objective: 'o', targetKpi: 'k', targetGmv: null, targetRoas: null, targetCtr: null, targetCvr: null,
      gmvAdjustmentReason: null, divisionTasks: [], divisionsInvolved: ['Ads'],
      plannedBriefOutline: '', timelineStart: '', timelineEnd: '',
    });
  });

  it('toStrategyInput maps structured KPI + division_tasks', () => {
    const got = toStrategyInput({
      objective: 'o', target_gmv: '30000000', target_roas: '5', target_ctr: '2.5', target_cvr: '3',
      gmv_adjustment_reason: 'klien minta agresif', divisions_involved: ['Creative'],
      division_tasks: [{ divisi: 'Creative', jenis: 'sku_optimize', jumlah: '7' }],
    });
    expect(got.targetGmv).toBe('30000000');
    expect(got.gmvAdjustmentReason).toBe('klien minta agresif');
    expect(got.divisionTasks).toEqual([{ divisi: 'Creative', jenis: 'sku_optimize', jumlah: '7' }]);
  });

  it('briefToWire maps a Brief; omits empty path-dependent + recurring fields', () => {
    const b: account.Brief = {
      id: 'BRF-202607-0001', serviceId: 'SVC-1', strategyId: '', assignedDivision: 'Creative',
      assignedPic: '', deliverableType: 'Video', quantityTarget: 12, dueDate: '2026-08-15', priority: 'High',
      recurring: false, recurringFrequency: '', recurringCount: 0, recurringEndDate: '', instructions: '',
      referenceAttachments: '', title: 'Promo', status: '[To Do]', revisionCount: 0, revisionFlagged: false,
      createdBy: 'EMP-SINTA', createdAt: new Date('2026-07-01T00:00:00.000Z'),
      stagePipelineCode: null, productionStage: null,
      clientId: 'CLI-202607-0001', clientNama: 'Alpha Digital', assignedPicNama: '',
    tanggalMulai: '',
    tanggalAkhir: '',
    budget: null,
    sourceCreativeBriefId: null,
    creativeNeedType: null,
    jumlahAnak: 0,
    intakeState: 'menunggu',
    outputLink: null,
    };
    expect(briefToWire(b)).toEqual({
      id: 'BRF-202607-0001', service_id: 'SVC-1', assigned_division: 'Creative', deliverable_type: 'Video',
      quantity_target: 12, due_date: '2026-08-15', priority: 'High', recurring: false, title: 'Promo',
      status: '[To Do]', revision_count: 0, revision_flagged: false, created_by: 'EMP-SINTA',
      created_at: '2026-07-01T00:00:00.000Z', stage_pipeline_code: null, production_stage: null,
      // Creative #3 — ketiganya nol omitempty: `assigned_pic_nama` tetap dikirim
      // sebagai `''` walau Brief ini belum punya PIC.
      client_id: 'CLI-202607-0001', client_nama: 'Alpha Digital', assigned_pic_nama: '',
      // A-req-1/2/3 — nol omitempty di sini, jadi keempatnya SELALU terkirim:
      // `''`/`null`/`0` adalah jawaban ("belum diisi"), kunci yang hilang bukan.
      tanggal_mulai: '', tanggal_akhir: '', budget: null,
      source_creative_brief_id: null, creative_need_type: null, jumlah_anak: 0, intake_state: 'menunggu', output_link: null,
    });
  });

  it('briefToWire includes strategy_id + recurring block when set', () => {
    const b: account.Brief = {
      id: 'BRF-1', serviceId: 'SVC-1', strategyId: 'STR-1', assignedDivision: 'Ads', assignedPic: 'EMP-A',
      deliverableType: 'Campaign', quantityTarget: 2, dueDate: '2026-08-15', priority: 'Medium',
      recurring: true, recurringFrequency: 'Weekly', recurringCount: 4, recurringEndDate: '2026-09-15',
      instructions: 'brief detail', referenceAttachments: 'link', title: 'Ads Q3', status: '[Approved]',
      revisionCount: 3, revisionFlagged: true, createdBy: 'EMP-SINTA', createdAt: new Date('2026-07-01T00:00:00.000Z'),
      stagePipelineCode: null, productionStage: null,
      clientId: 'CLI-202607-0002', clientNama: 'Beta Store', assignedPicNama: 'Rian Pratama',
    tanggalMulai: '',
    tanggalAkhir: '',
    budget: null,
    sourceCreativeBriefId: null,
    creativeNeedType: null,
    jumlahAnak: 0,
    intakeState: 'menunggu',
    outputLink: null,
    };
    const w = briefToWire(b);
    expect(w.strategy_id).toBe('STR-1');
    expect(w.assigned_pic).toBe('EMP-A');
    expect(w.recurring_frequency).toBe('Weekly');
    expect(w.recurring_count).toBe(4);
    expect(w.recurring_end_date).toBe('2026-09-15');
    expect(w.revision_flagged).toBe(true);
  });

  it('toBriefInput maps snake_case body → camelCase BriefInput (defaults)', () => {
    expect(toBriefInput({ title: 'T', assigned_division: 'Creative', deliverable_type: 'Video', quantity_target: 5, due_date: '2026-08-15', priority: 'High' })).toEqual({
      title: 'T', strategyId: '', assignedDivision: 'Creative', assignedPic: '', deliverableType: 'Video',
      quantityTarget: 5, dueDate: '2026-08-15', priority: 'High', recurring: false, recurringFrequency: '',
      recurringCount: 0, recurringEndDate: '', instructions: '', referenceAttachments: '', isAddendum: false,
      // A-req-1/2 — default aman: '' / null berarti "tidak diisi", dan
      // `validateBrief` yang memutuskan apakah itu sah untuk Brief ini.
      tanggalMulai: '', tanggalAkhir: '', budget: null, sourceCreativeBriefId: null,
      creativeNeedType: null,
    });
  });

  it('complaintToWire maps a Complaint; omits empty related_ref/assigned_to/resolution_notes', () => {
    const c: account.Complaint = {
      id: 'CPL-202607-0001', clientId: 'CLI-1', relatedRef: '', source: 'WhatsApp (AM-logged)',
      description: 'telat', severity: 'High', status: '[Open]', assignedTo: '', resolutionNotes: '',
      createdBy: 'EMP-SINTA', createdAt: new Date('2026-07-01T00:00:00.000Z'),
    };
    expect(complaintToWire(c)).toEqual({
      id: 'CPL-202607-0001', client_id: 'CLI-1', source: 'WhatsApp (AM-logged)', description: 'telat',
      severity: 'High', status: '[Open]', created_by: 'EMP-SINTA', created_at: '2026-07-01T00:00:00.000Z',
    });
  });

  it('toComplaintInput maps snake_case body → camelCase ComplaintInput', () => {
    expect(toComplaintInput({ description: 'd', severity: 'Low', related_ref: 'SVC-1' })).toEqual({
      description: 'd', severity: 'Low', relatedRef: 'SVC-1',
    });
  });
});

describe('M12 task wire mappers', () => {
  it('metricsToWire maps Metrics; revision-SLA fields are N/A for a Brief-as-task', () => {
    const m: task.Metrics = {
      briefId: 'BRF-1', status: '[Approved]', slaTargetHours: 24, turnaroundHours: 12,
      revisionTurnaroundHours: null, speedScorePct: 50, speedScoreDisplay: '50.00%',
      revisionSlaTargetHours: null, revisionSpeedScorePct: null, revisionSpeedScoreDisplay: 'N/A', revisionCount: 1,
      revisionFlagged: false, approvedAt: new Date('2026-07-01T00:00:00.000Z'), approvedPeriodWib: '2026-07',
      turnaroundKerjaHours: 12, waktuAmBelumBukaHours: 0, waktuAmReviewHours: 0,
      speedScoreKerjaPct: 50, speedScoreKerjaDisplay: '50.00%',
    };
    expect(metricsToWire(m)).toEqual({
      brief_id: 'BRF-1', status: '[Approved]', sla_target_hours: 24, turnaround_hours: 12,
      revision_turnaround_hours: null, speed_score_pct: 50, speed_score_display: '50.00%',
      revision_sla_target_hours: null, revision_speed_score_pct: null, revision_speed_score_display: 'N/A',
      revision_count: 1, revision_flagged: false, approved_at: '2026-07-01T00:00:00.000Z', approved_period_wib: '2026-07',
      turnaround_kerja_hours: 12, waktu_am_belum_buka_hours: 0, waktu_am_review_hours: 0,
      speed_score_kerja_pct: 50, speed_score_kerja_display: '50.00%',
    });
  });

  it('blockRequestToWire maps a BlockRequest (nullable resolve fields)', () => {
    const b: task.BlockRequest = {
      id: 'BBR-1', entityId: 'BRF-1', reason: 'wait', status: 'pending', requestedBy: 'ZZ-C',
      resolvedBy: null, resolvedAt: null, createdAt: new Date('2026-07-01T00:00:00.000Z'),
    };
    expect(blockRequestToWire(b)).toEqual({
      id: 'BBR-1', entity_id: 'BRF-1', reason: 'wait', status: 'pending', requested_by: 'ZZ-C',
      resolved_by: null, resolved_at: null, created_at: '2026-07-01T00:00:00.000Z',
    });
  });

  it('pendingBlockRequestToWire maps a PendingBlockRequest', () => {
    const b: task.PendingBlockRequest = {
      id: 'BBR-1', source: 'brief', entityId: 'BRF-1', division: 'Creative', clientId: 'CLI-1', toko: 'Toko C',
      reason: 'wait', requestedBy: 'ZZ-C', requestedByNama: 'Zizi', createdAt: new Date('2026-07-01T00:00:00.000Z'),
    };
    expect(pendingBlockRequestToWire(b)).toEqual({
      id: 'BBR-1', source: 'brief', entity_id: 'BRF-1', division: 'Creative', client_id: 'CLI-1', toko: 'Toko C',
      reason: 'wait', requested_by: 'ZZ-C', requested_by_nama: 'Zizi', created_at: '2026-07-01T00:00:00.000Z',
    });
  });
});

describe('M7 creative wire mappers', () => {
  it('assetToWire maps an Asset; omits absent PIC/link and null numeric fields', () => {
    const a: creative.Asset = {
      id: 'AST-202607-0001', briefId: 'BRF-1', assetType: 'Product Video', sequenceNo: 1, assignedPic: '',
      outputLink: '', status: '[To Do]', slaTargetHours: null, revisionSlaHours: null, hoursLogged: null,
      attributedGmv: null, revisionCount: 0, revisionFlagged: false, createdBy: 'ZZ-C',
      createdAt: new Date('2026-07-01T00:00:00.000Z'),
    };
    expect(assetToWire(a)).toEqual({
      id: 'AST-202607-0001', brief_id: 'BRF-1', asset_type: 'Product Video', sequence_no: 1, status: '[To Do]',
      revision_count: 0, revision_flagged: false, created_by: 'ZZ-C', created_at: '2026-07-01T00:00:00.000Z',
    });
  });

  it('assetToWire includes PIC, link, and numeric fields when set', () => {
    const a: creative.Asset = {
      id: 'AST-1', briefId: 'BRF-1', assetType: 'Video', sequenceNo: 2, assignedPic: 'ZZ-C',
      outputLink: 'https://drive/x', status: '[Approved]', slaTargetHours: 24, revisionSlaHours: 8,
      hoursLogged: 4.5, attributedGmv: 1000000, revisionCount: 2, revisionFlagged: false, createdBy: 'ZZ-C',
      createdAt: new Date('2026-07-01T00:00:00.000Z'),
    };
    const w = assetToWire(a);
    expect(w.assigned_pic).toBe('ZZ-C');
    expect(w.output_link).toBe('https://drive/x');
    expect(w.sla_target_hours).toBe(24);
    expect(w.revision_sla_target_hours).toBe(8);
    expect(w.hours_logged).toBe(4.5);
    expect(w.attributed_gmv).toBe(1000000);
  });

  it('toAssetInput maps snake_case body → camelCase AssetInput (defaults)', () => {
    expect(toAssetInput({ sequence_no: 3 })).toEqual({ sequenceNo: 3, assignedPic: '' });
    expect(toAssetInput({ sequence_no: 1, assigned_pic: 'ZZ-C' })).toEqual({ sequenceNo: 1, assignedPic: 'ZZ-C' });
  });
});

describe('M8 ads wire mappers', () => {
  it('campaignToWire maps a Campaign with its derived metrics', () => {
    const c: ads.Campaign = {
      id: 'ADC-202607-0001', briefId: 'BRF-1', clientId: 'CLI-1', platform: 'Shopee Ads', objective: 'Sales',
      budget: 8000000, budgetDisplay: 'Rp. 8.000.000,00', startDate: '2026-07-01', endDate: '2026-08-31',
      targetKpi: 'ROAS ≥ 4x', status: '[Active]', tipeIklan: 'GMV Max Product', additionalDays: 0,
      iklanMulai: '2026-07-03', iklanSelesai: '2026-07-20', hariIklanBerjalan: 18, // ADS-PERIODE-IKLAN-AKTUAL
      hariIklanAktif: 16, estimasiBudgetTerpakai: 128000000, estimasiBudgetTerpakaiDisplay: 'Rp. 128.000.000,00', // ADS-REVISI-UI R1
      sourceCreativeBriefId: 'BRF-202607-0009', // B-5/K-3
      riset: {
        runId: 'ASR-202612-0001',
        sku: [{ kode: 'P1', nama: 'Serum', label: 'SCALE UP', budgetHarian: 100000, cpcMaks: null }],
        video: [{ url: 'https://www.tiktok.com/@a/video/1', kreator: 'a', caption: 'c', sku: 'P1', gpm: 5000, gmv: 250000 }],
      },
      totalSpend: 1000000, totalSpendDisplay: 'Rp. 1.000.000,00',
      totalGmv: 4000000, totalGmvDisplay: 'Rp. 4.000.000,00', roas: 4, roasDisplay: '4x', linkedAssetIds: ['AST-1'],
      metricEntryCount: 1, optimizationCount: 0, underperformingStreak: 0, escalationFlagged: false,
      createdBy: 'ZZ-ADV', createdAt: new Date('2026-07-01T00:00:00.000Z'),
    };
    const w = campaignToWire(c);
    expect(w.budget_display).toBe('Rp. 8.000.000,00');
    expect(w.roas).toBe(4);
    expect(w.roas_display).toBe('4x');
    expect(w.linked_asset_ids).toEqual(['AST-1']);
    expect(w.escalation_flagged).toBe(false);
    expect(w.created_at).toBe('2026-07-01T00:00:00.000Z');
    expect(w.tipe_iklan).toBe('GMV Max Product');
    expect(w.additional_days).toBe(0);
    expect(w.iklan_mulai).toBe('2026-07-03');
    expect(w.iklan_selesai).toBe('2026-07-20');
    expect(w.hari_iklan_berjalan).toBe(18);
    expect(w.hari_iklan_aktif).toBe(16);
    expect(w.estimasi_budget_terpakai).toBe(128000000);
    expect(w.estimasi_budget_terpakai_display).toBe('Rp. 128.000.000,00');
    expect(w.riset).toEqual({
      run_id: 'ASR-202612-0001',
      sku: [{ kode: 'P1', nama: 'Serum', label: 'SCALE UP', budget_harian: 100000, cpc_maks: null }],
      video: [{ url: 'https://www.tiktok.com/@a/video/1', kreator: 'a', caption: 'c', sku: 'P1', gpm: 5000, gmv: 250000 }],
    });
  });

  it('metricEntryToWire + optimizationToWire map their records', () => {
    const m: ads.MetricEntry = {
      id: 'MTR-1', campaignId: 'ADC-1', periodStart: '2026-07-01', periodEnd: '2026-07-07', spend: 1000000,
      gmv: 4000000, entryMethod: 'Manual', enteredBy: 'ZZ-ADV', createdAt: new Date('2026-07-01T00:00:00.000Z'),
    };
    expect(metricEntryToWire(m)).toEqual({
      id: 'MTR-1', campaign_id: 'ADC-1', period_start: '2026-07-01', period_end: '2026-07-07', spend: 1000000,
      gmv: 4000000, entry_method: 'Manual', entered_by: 'ZZ-ADV', created_at: '2026-07-01T00:00:00.000Z',
    });
    const o: ads.Optimization = {
      id: 'OPT-1', campaignId: 'ADC-1', changeType: 'Budget', beforeValue: '8000000', afterValue: '9000000',
      reason: 'scale', actor: 'ZZ-ADV', createdAt: new Date('2026-07-01T00:00:00.000Z'),
    };
    expect(optimizationToWire(o).change_type).toBe('Budget');
    expect(optimizationToWire(o).before_value).toBe('8000000');
  });
});

describe('M9 kol wire mappers', () => {
  it('bookingToWire maps a Booking; omits absent optionals + null numerics', () => {
    const b: kol.Booking = {
      id: 'BKG-202607-0001', briefId: 'BRF-1', creatorName: 'Creator A', creatorHandle: '', platform: 'TikTok',
      niche: '', sourcePool: 'MCN MEA Roster', poolReference: '', agreedRate: 1500000,
      agreedRateDisplay: 'Rp. 1.500.000,00', status: '[Sourcing]', contentLink: '', qcNotes: '',
      slaTargetHours: null, hoursLogged: null, assignedCoordinator: 'ZZ-COORD', attributedGmv: null,
      qtyVideo: 0, qtyLive: 0,
      revisionCount: 0, paymentStatus: '', sourcingStallFlagged: false,
      createdBy: 'ZZ-COORD', createdAt: new Date('2026-07-01T00:00:00.000Z'),
    };
    const w = bookingToWire(b);
    expect(w.agreed_rate_display).toBe('Rp. 1.500.000,00');
    expect(w.sourcing_stall_flagged).toBe(false);
    expect(w.qty_video).toBe(0);
    expect(w.qty_live).toBe(0);
    expect(w.assigned_coordinator).toBe('ZZ-COORD');
    expect(w).not.toHaveProperty('sla_target_hours');
    expect(w).not.toHaveProperty('content_link');
    expect(w.payment_status).toBe('');
  });

  it('creatorListToWire maps the compiled list (nullable last_compiled)', () => {
    const c: kol.CreatorList = {
      briefId: 'BRF-1', creatorListLink: 'https://drive/x', includedBookings: ['BKG-1'],
      lastCompiled: new Date('2026-07-01T00:00:00.000Z'), eligibleBookings: ['BKG-1'],
    };
    expect(creatorListToWire(c)).toEqual({
      brief_id: 'BRF-1', creator_list_link: 'https://drive/x', included_bookings: ['BKG-1'],
      last_compiled: '2026-07-01T00:00:00.000Z', eligible_bookings: ['BKG-1'],
    });
  });
});

describe('sessionToWire', () => {
  const base: livestream.Session = {
    id: 'LSS-202608-0001',
    briefId: 'BRF-202608-0001',
    vendorId: null,
    platform: 'TikTok Shop Live',
    requestedDatetime: new Date('2026-08-01T15:00:00.000Z'),
    targetDurationHours: 2,
    productsTalent: '',
    specialInstructions: '',
    status: '[Requested]',
    actualDatetime: null,
    actualDurationHours: null,
    viewersPeak: null,
    viewersAvg: null,
    ordersGenerated: null,
    gmv: null,
    gmvDisplay: '',
    vendorReportLink: '',
    reconciliationNotes: '',
    dataConfidenceTier: 'Vendor-Reported',
    createdBy: 'ZZ-AM',
    createdAt: new Date('2026-07-25T00:00:00.000Z'),
  };

  it('maps a fresh [Requested] session, omitting every unset result field', () => {
    expect(sessionToWire(base)).toEqual({
      id: 'LSS-202608-0001',
      brief_id: 'BRF-202608-0001',
      vendor_id: null,
      platform: 'TikTok Shop Live',
      requested_datetime: '2026-08-01T15:00:00.000Z',
      target_duration_hours: 2,
      status: '[Requested]',
      data_confidence_tier: 'Vendor-Reported',
      created_by: 'ZZ-AM',
      created_at: '2026-07-25T00:00:00.000Z',
    });
  });

  it('maps a [Completed] session: gmv as a raw number + pre-formatted gmv_display', () => {
    const wire = sessionToWire({
      ...base,
      status: '[Completed]',
      productsTalent: 'Skincare',
      actualDatetime: new Date('2026-08-01T15:05:00.000Z'),
      actualDurationHours: 2.5,
      viewersPeak: 1200,
      ordersGenerated: 150,
      gmv: '5000000.00',
      gmvDisplay: 'Rp. 5.000.000,00',
      vendorReportLink: 'https://vendor/report/1',
    });
    expect(wire.gmv).toBe(5000000); // raw rupiah number for calc/sort
    expect(wire.gmv_display).toBe('Rp. 5.000.000,00'); // never reformatted in FE
    expect(wire.actual_datetime).toBe('2026-08-01T15:05:00.000Z');
    expect(wire.actual_duration_hours).toBe(2.5);
    expect(wire.viewers_peak).toBe(1200);
    expect(wire).not.toHaveProperty('viewers_avg'); // still unset → omitted
    expect(wire.orders_generated).toBe(150);
    expect(wire.products_talent).toBe('Skincare');
    expect(wire.vendor_report_link).toBe('https://vendor/report/1');
  });

  it('keeps orders_generated: 0 (a real zero is not "unset")', () => {
    expect(sessionToWire({ ...base, ordersGenerated: 0 }).orders_generated).toBe(0);
  });
});

describe('M3 campaign wire mappers', () => {
  it('marketingCampaignToWire maps a Campaign (owner→owner_employee_id, nullable end_date)', () => {
    const c: campaign.Campaign = {
      id: 'CMP-202603-0001', name: 'Promo', channel: 'TikTok Ads', online: true, offline: false,
      startDate: '2026-03-02', endDate: null, owner: 'EMP-LIA', status: 'Draft',
      createdBy: 'EMP-LIA', createdAt: new Date('2026-03-01T00:00:00.000Z'),
    };
    expect(marketingCampaignToWire(c)).toEqual({
      id: 'CMP-202603-0001', name: 'Promo', channel: 'TikTok Ads', online: true, offline: false,
      start_date: '2026-03-02', end_date: null, owner_employee_id: 'EMP-LIA', status: 'Draft',
      created_by: 'EMP-LIA', created_at: '2026-03-01T00:00:00.000Z',
    });
    expect(marketingCampaignToWire({ ...c, endDate: '2026-03-31' }).end_date).toBe('2026-03-31');
  });

  it('campaignRollupToWire maps the derived funnel', () => {
    const r: campaign.Rollup = {
      campaignId: 'CMP-1', leadsGenerated: 3, realLeads: 1, clientsWon: 2,
      totalValueWon: '26900000.00', totalValueWonIdr: 'Rp. 26.900.000,00',
    };
    expect(campaignRollupToWire(r)).toEqual({
      campaign_id: 'CMP-1', leads_generated: 3, real_leads: 1, clients_won: 2,
      total_value_won: '26900000.00', total_value_won_idr: 'Rp. 26.900.000,00',
    });
  });
});

describe('M2 marketing wire mappers', () => {
  it('performanceRecordToWire maps the record', () => {
    const r: marketing.Record = {
      campaignId: 'CMP-1', budget: '5000000.00', budgetIdr: 'Rp. 5.000.000,00',
      online: true, offline: false, createdBy: 'EMP-LIA',
    };
    expect(performanceRecordToWire(r)).toEqual({
      campaign_id: 'CMP-1', budget: '5000000.00', budget_idr: 'Rp. 5.000.000,00',
      online: true, offline: false, created_by: 'EMP-LIA',
    });
  });

  it('marketingMetricsToWire maps every metric field incl. junk breakdown', () => {
    const m: marketing.Metrics = {
      campaignId: 'CMP-1', owner: 'EMP-LIA', online: true, offline: false, budget: '5000000.00', budgetIdr: 'Rp. 5.000.000,00',
      leadByDashboard: 46, leadRealBySales: 12, leadQualityRate: '26%',
      attributedSales: 'Rp. 21.900.000,00', attributedSalesDecimal: '21900000.00',
      costPerLead: 'Rp. 108.695,00', costPerRealLead: 'Rp. 416.666,00', roas: '4.38',
      collectedSales: 'Rp. 4.000.000,00', collectedSalesDecimal: '4000000.00', collectedRoas: '0.80',
      junkBreakdown: [{ reason: '[Bukan seller]', count: 2 }],
    };
    expect(marketingMetricsToWire(m)).toEqual({
      campaign_id: 'CMP-1', owner_employee_id: 'EMP-LIA', online: true, offline: false, budget: '5000000.00', budget_idr: 'Rp. 5.000.000,00',
      lead_by_dashboard: 46, lead_real_by_sales: 12, lead_quality_rate: '26%',
      attributed_sales: 'Rp. 21.900.000,00', attributed_sales_decimal: '21900000.00',
      cost_per_lead: 'Rp. 108.695,00', cost_per_real_lead: 'Rp. 416.666,00', roas: '4.38',
      collected_sales: 'Rp. 4.000.000,00', collected_sales_decimal: '4000000.00', collected_roas: '0.80',
      junk_breakdown: [{ reason: '[Bukan seller]', count: 2 }],
    });
  });
});

describe('notification wire mappers (C-02)', () => {
  const read: notification.Notification = {
    id: '9007199254740993', // beyond Number.MAX_SAFE_INTEGER — must stay a string
    eventType: 'm0.negotiation.decision',
    entityType: 'attempt',
    entityId: 'PRSP-202607-0001',
    deepLink: '/attempts/PRSP-202607-0001',
    actor: 'EMP-SPV',
    createdAt: new Date('2026-07-28T03:00:00.000Z'),
    readAt: new Date('2026-07-28T04:30:00.000Z'),
  };

  it('notificationToWire maps every field, ids as strings and dates as ISO', () => {
    expect(notificationToWire(read)).toEqual({
      id: '9007199254740993',
      event_type: 'm0.negotiation.decision',
      entity_type: 'attempt',
      entity_id: 'PRSP-202607-0001',
      deep_link: '/attempts/PRSP-202607-0001',
      actor: 'EMP-SPV',
      created_at: '2026-07-28T03:00:00.000Z',
      read_at: '2026-07-28T04:30:00.000Z',
    });
  });

  it('an unread row carries read_at: null, not an omitted key', () => {
    const wire = notificationToWire({ ...read, readAt: null });
    expect(wire.read_at).toBeNull();
    expect('read_at' in wire).toBe(true);
  });

  it('inboxToWire builds the { data, unread_count } envelope the FE expects', () => {
    expect(inboxToWire({ items: [read], unreadCount: 3 })).toEqual({
      data: [notificationToWire(read)],
      unread_count: 3,
    });
    expect(inboxToWire({ items: [], unreadCount: 0 })).toEqual({ data: [], unread_count: 0 });
  });
});

describe('M0 quote preview wire mapper (C-03 finding)', () => {
  const quote: sales.Quote = {
    lines: [
      {
        serviceId: 'MSV-202607-0001',
        name: 'Shopee Ads Management',
        quantity: 2,
        unit: 'bulan',
        standardPriceIdr: 'Rp. 3.500.000,00',
        komisiIdr: 'Rp. 350.000,00',
        subtotalIdr: 'Rp. 7.000.000,00',
      },
    ],
    // bigint — JSON.stringify throws on these; the mapper must drop them.
    estimasiNilai: 7_000_000n,
    totalPPN: 770_000n,
    nilaiDitagih: 7_770_000n,
    totalKomisi: 350_000n,
    estimasiNilaiIdr: 'Rp. 7.000.000,00',
    totalPPNIdr: 'Rp. 770.000,00',
    nilaiDitagihIdr: 'Rp. 7.770.000,00',
    totalKomisiIdr: 'Rp. 350.000,00',
  };

  it('maps to the snake_case shape web-internal declares', () => {
    expect(quoteToWire(quote)).toEqual({
      lines: [
        {
          service_id: 'MSV-202607-0001',
          name: 'Shopee Ads Management',
          quantity: 2,
          unit: 'bulan',
          standard_price_idr: 'Rp. 3.500.000,00',
          komisi_idr: 'Rp. 350.000,00',
          subtotal_idr: 'Rp. 7.000.000,00',
        },
      ],
      estimasi_nilai_idr: 'Rp. 7.000.000,00',
      total_ppn_idr: 'Rp. 770.000,00',
      nilai_ditagih_idr: 'Rp. 7.770.000,00',
      total_komisi_idr: 'Rp. 350.000,00',
    });
  });

  it('is JSON-serializable — the raw domain Quote is NOT (the actual bug)', () => {
    // Guards the regression: returning the domain object produced a 500
    // "Do not know how to serialize a BigInt" on every successful quote.
    expect(() => JSON.stringify(quote)).toThrow(TypeError);
    expect(() => JSON.stringify(quoteToWire(quote))).not.toThrow();
  });

  it('exposes no raw money scalar (house rule #4 — Go marks them json:"-")', () => {
    const wire = quoteToWire(quote) as unknown as Record<string, unknown>;
    expect('estimasiNilai' in wire).toBe(false);
    expect('totalKomisi' in wire).toBe(false);
    expect(JSON.stringify(wire)).not.toMatch(/7000000|350000(?!,)/);
  });
});

/**
 * Feedback OD 2026-09-07, Finance #1. Rantainya empat mata: kueri domain
 * (`join clients`, F-2) → aggregate → wire → tipe FE → halaman. Tiga mata sudah
 * punya penjaganya (tes domain di bawah RLS, dan `shape-parity` yang menolak
 * kunci wire yang tidak dipunyai tipe FE). Mata wire-nya belum, karena
 * `transactionToWire` sebelum ini tidak punya tes sama sekali — jadi `toko` bisa
 * hilang persis di titik yang bentuknya paling mudah salah.
 */
describe('M5 transactionToWire (Finance #1 — antrean menyebut nama toko)', () => {
  const trx: finance.TransactionAggregate = {
    id: 'TRX-202607-0001',
    clientId: 'CLI-202607-0001',
    toko: 'Alpha Digital',
    scheme: '[Bayar Penuh]',
    totalAgreedValue: '9000000.00',
    amountVerified: '4000000.00',
    amountOutstanding: '5000000.00',
    selisihTidakDitagih: '0',
    paymentStatus: '[Terverifikasi - Sebagian]',
    bermasalah: false,
    contractAttachment: null,
    belumSpk: true,
    releasedToAccountAt: null,
    installments: [],
  };

  it('sends selisih_tidak_ditagih as formatted IDR, never a missing key (selisih pembayaran 2026-12-02)', () => {
    expect(transactionToWire(trx).selisih_tidak_ditagih).toBe('Rp. 0,00');
    expect(transactionToWire({ ...trx, selisihTidakDitagih: '1500.00' }).selisih_tidak_ditagih).toBe('Rp. 1.500,00');
  });

  it('carries the "Belum SPK" flag explicitly, both ways (SPK opsional 2026-11-06)', () => {
    expect(transactionToWire(trx).belum_spk).toBe(true);
    const done = transactionToWire({ ...trx, contractAttachment: 'https://drive/spk.pdf', belumSpk: false });
    expect(done.belum_spk).toBe(false);
    expect(done.contract_attachment).toBe('https://drive/spk.pdf');
  });

  it('carries toko through to the wire, alongside client_id — not instead of it', () => {
    const w = transactionToWire(trx);
    expect(w.toko).toBe('Alpha Digital');
    // `client_id` tetap ada: halaman memakai nama untuk DIBACA dan id untuk
    // MENAUT + mencocokkan dengan sistem lain. Menggantikannya, bukan
    // menambahkan, akan mematikan tautannya.
    expect(w.client_id).toBe('CLI-202607-0001');
  });

  it('never omits toko — an absent key blanks the column the fix was for', () => {
    const w = transactionToWire({ ...trx, toko: '' }) as unknown as Record<string, unknown>;
    expect('toko' in w, 'toko must be sent even when empty').toBe(true);
    expect(w.toko).toBe('');
  });
});

describe('M4 clientDetailToWire (O41 #1 — the Client Record contract)', () => {
  const detail: sales.ClientDetail = {
    id: 'CLI-202607-0001',
    leadId: 'LEAD-202607-0001',
    winningAttemptId: 'ATT-202607-0001',
    namaPic: 'Ibu Alpha',
    toko: 'Alpha Digital',
    kota: 'Jakarta',
    linkToko: 'https://shopee/alpha',
    kategori: 'Fashion',
    gmvBaseline: '50000000.00',
    targetGmv: '80000000.00',
    marketingBudget: '15000000.00',
    totalSales: '9000000.00',
    transactionId: 'TRX-202607-0001',
    originCampaignId: null,
    salesPicId: 'EMP-BUDI',
    salesPicNama: 'Budi',
    commissionPaymentPicId: 'EMP-BUDI',
    commissionPaymentPicNama: 'Budi',
    paymentIntent: '[Termin]',
    catatanClosing: 'Klien minta laporan tiap Senin.',
    releasedToAccountAt: null,
    createdAt: new Date('2026-07-01T03:00:00.000Z'),
    platforms: [
      { clientPlatformId: 1, platform: 'Shopee', storeLink: 'https://shopee/alpha', managedSince: new Date('2026-05-01T00:00:00.000Z'), active: true, tahapFokus: 'awareness', shopId: 'SHOP-001' },
      { clientPlatformId: 2, platform: 'TikTok Shop', storeLink: null, managedSince: null, active: false, tahapFokus: null, shopId: null },
    ],
    allocations: [{ salespersonId: 'EMP-BUDI', salespersonNama: 'Budi', basisPoints: 10000 }],
    services: [{
      id: 'SVC-202607-0001', masterServiceId: 'MSV-202607-0001', name: 'Shopee Ads Management',
      standardPrice: '9000000.00', commissionRule: '10% of standard price', status: 'Ongoing',
      requiresStrategyPlan: true,
    }],
    transaction: null,
    linkRisetAwal: 'https://docs.google.com/document/d/riset-alpha',
  };

  it('maps to the snake_case shape web-internal declares, money as IDR strings', () => {
    expect(clientDetailToWire(detail)).toEqual({
      id: 'CLI-202607-0001',
      nama_pic: 'Ibu Alpha',
      toko: 'Alpha Digital',
      kota: 'Jakarta',
      kategori: 'Fashion',
      link_toko: 'https://shopee/alpha',
      gmv_baseline: 'Rp. 50.000.000,00',
      target_gmv: 'Rp. 80.000.000,00',
      total_sales: 'Rp. 9.000.000,00',
      marketing_budget: 'Rp. 15.000.000,00',
      origin_campaign_id: '',
      sales_pic_id: 'EMP-BUDI',
      sales_pic_nama: 'Budi',
      commission_payment_pic_id: 'EMP-BUDI',
      commission_payment_pic_nama: 'Budi',
      transaction_id: 'TRX-202607-0001',
      payment_intent: '[Termin]',
      payment_status: '',
      contract_attachment: null,
      belum_spk: false,
      catatan_closing: 'Klien minta laporan tiap Senin.',
      released_to_account_at: null,
      platforms: [
        { client_platform_id: 1, platform: 'Shopee', store_link: 'https://shopee/alpha', managed_since: '2026-05-01', active: true, tahap_fokus: 'awareness', shop_id: 'SHOP-001' },
        { client_platform_id: 2, platform: 'TikTok Shop', store_link: undefined, managed_since: null, active: false, tahap_fokus: null, shop_id: null },
      ],
      sales_allocation: [{ salesperson_id: 'EMP-BUDI', basis_points: 10000 }],
      services: [{
        id: 'SVC-202607-0001', master_service_id: 'MSV-202607-0001', name: 'Shopee Ads Management',
        standard_price: 'Rp. 9.000.000,00', status: 'Ongoing',
      }],
      link_riset_awal: 'https://docs.google.com/document/d/riset-alpha',
    });
  });

  it('link_riset_awal: explicit null (bukan kunci hilang) bila belum ada / tak terbaca RLS', () => {
    const wire = clientDetailToWire({ ...detail, linkRisetAwal: null }) as unknown as Record<string, unknown>;
    expect(wire).toHaveProperty('link_riset_awal');
    expect(wire.link_riset_awal).toBeNull();
  });

  it('emits every key the FE `Client` type declares — the actual O41 #1 defect', () => {
    // Returning the raw domain object gave the FE camelCase keys, so every field
    // on the Client Record page read `undefined`. Assert the contract by name.
    const wire = clientDetailToWire(detail) as unknown as Record<string, unknown>;
    for (const key of [
      'id', 'nama_pic', 'toko', 'kota', 'link_toko', 'kategori', 'gmv_baseline', 'target_gmv',
      'total_sales', 'marketing_budget', 'origin_campaign_id', 'sales_pic_id', 'sales_pic_nama',
      'commission_payment_pic_id', 'commission_payment_pic_nama', 'transaction_id', 'payment_intent', 'payment_status',
      'contract_attachment', 'belum_spk', 'catatan_closing',
      'released_to_account_at', 'platforms', 'sales_allocation', 'services',
    ]) {
      expect(wire).toHaveProperty(key);
    }
    // …and none of the camelCase originals leak through.
    for (const leaked of ['namaPic', 'linkToko', 'gmvBaseline', 'targetGmv', 'totalSales', 'transactionId', 'paymentIntent']) {
      expect(leaked in wire).toBe(false);
    }
  });

  it('drops the keys Go clientView does not have (no lead/attempt leak)', () => {
    const wire = clientDetailToWire(detail) as unknown as Record<string, unknown>;
    for (const absent of ['lead_id', 'winning_attempt_id', 'created_at', 'transaction']) {
      expect(absent in wire).toBe(false);
    }
  });

  it('flattens the linked transaction payment_status; empty string when unlinked', () => {
    const wire = clientDetailToWire({
      ...detail,
      transaction: {
        id: 'TRX-202607-0001', paymentIntentScheme: '[Termin]', totalAgreedValue: '9000000.00',
        paymentStatus: '[Terverifikasi - Sebagian]', bermasalah: false, releasedToAccountAt: null,
        contractAttachment: null, belumSpk: true,
        installments: [],
      },
    });
    expect(wire.payment_status).toBe('[Terverifikasi - Sebagian]');
    expect(clientDetailToWire(detail).payment_status).toBe('');
  });

  it('carries the Sales-entered contract link; null + belum_spk=false when no transaction', () => {
    const base = {
      id: 'TRX-202607-0001', paymentIntentScheme: '[Termin]', totalAgreedValue: '9000000.00',
      paymentStatus: '[Menunggu Verifikasi]', bermasalah: false, releasedToAccountAt: null, installments: [],
    };
    const linked = clientDetailToWire({
      ...detail, transaction: { ...base, contractAttachment: 'https://drive/spk.pdf', belumSpk: false },
    });
    expect(linked.contract_attachment).toBe('https://drive/spk.pdf');
    expect(linked.belum_spk).toBe(false);
    const missing = clientDetailToWire({
      ...detail, transaction: { ...base, contractAttachment: null, belumSpk: true },
    });
    expect(missing.contract_attachment).toBeNull();
    expect(missing.belum_spk).toBe(true);
    const none = clientDetailToWire(detail);
    expect('contract_attachment' in none).toBe(true); // explicit null, never a missing key (O43)
    expect(none.contract_attachment).toBeNull();
    expect(none.belum_spk).toBe(false);
  });

  it('sales_admin: link SPK dari finance.spkLinkOfClient bila transaksi tak terbaca RLS — tanpa nominal/status', () => {
    const wire = clientDetailToWire(detail, {
      transactionId: 'TRX-202607-0001', contractAttachment: 'https://drive/spk.pdf', belumSpk: false,
    });
    expect(wire.contract_attachment).toBe('https://drive/spk.pdf');
    expect(wire.belum_spk).toBe(false);
    expect(wire.payment_status).toBe('');
    const belum = clientDetailToWire(detail, { transactionId: 'TRX-1', contractAttachment: null, belumSpk: true });
    expect(belum.contract_attachment).toBeNull();
    expect(belum.belum_spk).toBe(true);
  });

  it('nullable money stays null; a null origin campaign / intent becomes an empty string', () => {
    const wire = clientDetailToWire({
      ...detail, marketingBudget: null, paymentIntent: null, transactionId: null, releasedToAccountAt: new Date('2026-07-05T09:30:00.000Z'),
    });
    expect(wire.marketing_budget).toBeNull();
    expect(wire.payment_intent).toBe('');
    expect(wire.transaction_id).toBe('');
    expect(wire.released_to_account_at).toBe('2026-07-05T09:30:00.000Z');
  });

  it('catatan_closing: explicit null (bukan kunci hilang) untuk klien lahir sebelum 2026-11-27', () => {
    const wire = clientDetailToWire({ ...detail, catatanClosing: null }) as unknown as Record<string, unknown>;
    expect(wire).toHaveProperty('catatan_closing');
    expect(wire.catatan_closing).toBeNull();
  });

  it('renders zero money as Rp. 0,00 rather than throwing or emitting a bare 0', () => {
    const wire = clientDetailToWire({ ...detail, totalSales: '0.00', gmvBaseline: '0' });
    expect(wire.total_sales).toBe('Rp. 0,00');
    expect(wire.gmv_baseline).toBe('Rp. 0,00');
  });
});

describe('M4 clientListRowToWire (the roster page read res.data)', () => {
  const row: client.ClientListRow = {
    id: 'CLI-202607-0001',
    toko: 'Alpha Digital',
    namaPic: 'Ibu Alpha',
    kota: 'Jakarta',
    kategori: 'Fashion',
    salesPicId: 'EMP-BUDI',
    salesPicNama: 'Budi',
    assignedAmId: null,
    paymentIntent: '[Termin]',
    releasedToAccountAt: null,
    createdAt: new Date('2026-07-01T03:00:00.000Z'),
    contractDurasiBulan: 12,
    contractTanggalMulai: '2026-01-01',
    contractTanggalAkhir: '2027-01-01',
    tanggalClosing: new Date('2026-07-01T03:00:00.000Z'),
    lamaMenungguHari: 5,
  };

  it('maps to snake_case', () => {
    expect(clientListRowToWire(row)).toEqual({
      id: 'CLI-202607-0001',
      toko: 'Alpha Digital',
      nama_pic: 'Ibu Alpha',
      kota: 'Jakarta',
      kategori: 'Fashion',
      sales_pic_id: 'EMP-BUDI',
      sales_pic_nama: 'Budi',
      assigned_am_id: null,
      payment_intent: '[Termin]',
      released_to_account_at: null,
      created_at: '2026-07-01T03:00:00.000Z',
      contract_durasi_bulan: 12,
      contract_tanggal_mulai: '2026-01-01',
      contract_tanggal_akhir: '2027-01-01',
      tanggal_closing: '2026-07-01T03:00:00.000Z',
      lama_menunggu_hari: 5,
    });
  });

  it('tanggal closing / lama menunggu: null eksplisit, bukan kunci hilang (feedback OD 27-10)', () => {
    const wire = clientListRowToWire({ ...row, tanggalClosing: null, lamaMenungguHari: null });
    expect(wire).toHaveProperty('tanggal_closing', null);
    expect(wire).toHaveProperty('lama_menunggu_hari', null);
  });

  it('a client with no contract yet renders all three as null (FS-5b)', () => {
    const wire = clientListRowToWire({
      ...row, contractDurasiBulan: null, contractTanggalMulai: null, contractTanggalAkhir: null,
    });
    expect(wire.contract_durasi_bulan).toBeNull();
    expect(wire.contract_tanggal_mulai).toBeNull();
    expect(wire.contract_tanggal_akhir).toBeNull();
  });

  it('covers every field the roster page renders', () => {
    const wire = clientListRowToWire(row) as unknown as Record<string, unknown>;
    for (const key of [
      'id', 'toko', 'kota', 'kategori', 'sales_pic_id', 'sales_pic_nama', 'payment_intent', 'released_to_account_at',
      'contract_durasi_bulan', 'contract_tanggal_mulai', 'contract_tanggal_akhir',
      'tanggal_closing', 'lama_menunggu_hari',
    ]) {
      expect(wire).toHaveProperty(key);
    }
  });

  it('a client with no intent yet renders as an empty string, not null', () => {
    expect(clientListRowToWire({ ...row, paymentIntent: null }).payment_intent).toBe('');
  });
});

// ---------------------------------------------------------------------------
// Admin plane (O44) — the shapes the two previously-dead admin pages read.
// ---------------------------------------------------------------------------

describe('adminEmployeeToWire', () => {
  const row: admin.EmployeeRow = {
    employeeId: '2504240539',
    nama: 'NIKEN SEPTA ARISANDHY',
    email: 'arisandhyyy@gmail.com',
    divisi: 'BUSINESS DEVELOPMENT',
    jabatan: 'MARKETING STRATEGIST',
    statusAktif: true,
    flagged: false,
    syncedAt: new Date('2026-07-29T02:00:00Z'),
    resignedAt: null,
    hrisConnected: true,
    officeEmail: 'niken@smarketing.id',
  };

  it('emits snake_case with the date as an ISO string', () => {
    expect(adminEmployeeToWire(row)).toEqual({
      employee_id: '2504240539',
      nama: 'NIKEN SEPTA ARISANDHY',
      email: 'arisandhyyy@gmail.com',
      divisi: 'BUSINESS DEVELOPMENT',
      jabatan: 'MARKETING STRATEGIST',
      status_aktif: true,
      flagged: false,
      synced_at: '2026-07-29T02:00:00.000Z',
      resigned_at: null,
      hris_connected: true,
      office_email: 'niken@smarketing.id',
      // 2026-12-15: tanpa lampiran akses ⇒ kunci tetap ada (null / false / 0).
      level_akses: null,
      akses_od: false,
      akses_director: false,
      akses_sales_admin: false,
      jumlah_anggota_tim: 0,
    });
  });

  it('melampirkan Level Akses dari employee_claims (2026-12-15)', () => {
    const w = adminEmployeeToWire({
      ...row,
      akses: { level: 'lead', od: false, director: false, salesAdmin: false, jumlahAnggotaTim: 5 },
    });
    expect(w.level_akses).toBe('lead');
    expect(w.jumlah_anggota_tim).toBe(5);
  });

  it('sends HRIS fields explicitly for a local (not connected) account', () => {
    const w = adminEmployeeToWire({ ...row, hrisConnected: false, officeEmail: null });
    expect(w.hris_connected).toBe(false);
    expect(w).toHaveProperty('office_email', null);
  });

  it('covers every field the Karyawan page renders', () => {
    // O43's lesson: a MISSING key is what blanks a page, so assert presence of
    // exactly what the table body reads.
    const wire = adminEmployeeToWire(row) as unknown as Record<string, unknown>;
    for (const key of [
      'employee_id', 'nama', 'email', 'divisi', 'jabatan', 'status_aktif', 'flagged',
      // The Resign action is gated on this key, so an absent one would re-offer
      // the button on someone who has already left.
      'resigned_at',
    ]) {
      expect(wire).toHaveProperty(key);
    }
  });

  it('a never-synced employee renders synced_at as null, not a bogus date', () => {
    expect(adminEmployeeToWire({ ...row, syncedAt: null }).synced_at).toBeNull();
  });
});

describe('vendorAccountToWire (LT-61 follow-up — admin provisioning screen)', () => {
  it('emits snake_case with an account present', () => {
    const row: vendor.VendorAccountRow = {
      vendorId: 'VND-202608-0001',
      namaVendor: 'PT Live Kita',
      authUserId: '11111111-1111-1111-1111-111111111111',
      email: 'vendor@example.test',
      statusAktif: true,
      createdAt: '2026-09-04T00:00:00.000Z',
      createdBy: 'ZZ-DIR',
    };
    expect(vendorAccountToWire(row)).toEqual({
      vendor_id: 'VND-202608-0001',
      nama_vendor: 'PT Live Kita',
      auth_user_id: '11111111-1111-1111-1111-111111111111',
      email: 'vendor@example.test',
      status_aktif: true,
      created_at: '2026-09-04T00:00:00.000Z',
      created_by: 'ZZ-DIR',
    });
  });

  it('renders every account field as null for a vendor with no account — never omitted (O43)', () => {
    const row: vendor.VendorAccountRow = {
      vendorId: 'VND-202608-0002',
      namaVendor: 'PT Belum Login',
      authUserId: null,
      email: null,
      statusAktif: null,
      createdAt: null,
      createdBy: null,
    };
    const wire = vendorAccountToWire(row) as unknown as Record<string, unknown>;
    for (const key of ['auth_user_id', 'email', 'status_aktif', 'created_at', 'created_by']) {
      expect(wire).toHaveProperty(key);
      expect(wire[key]).toBeNull();
    }
  });
});

describe('roleMappingToWire', () => {
  const m: admin.RoleMapping = {
    id: '31',
    divisi: 'BUSINESS DEVELOPMENT',
    jabatan: 'MARKETING STRATEGIST',
    division: 'Marketing',
    level: 'staff',
    createdAt: new Date('2026-07-29T02:00:00Z'),
  };

  it('keeps id a STRING — it is a bigint (the C03-F2 class of bug)', () => {
    const wire = roleMappingToWire(m);
    expect(wire.id).toBe('31');
    expect(typeof wire.id).toBe('string');
  });

  it('emits every field the role-mappings page renders', () => {
    expect(roleMappingToWire(m)).toEqual({
      id: '31',
      divisi: 'BUSINESS DEVELOPMENT',
      jabatan: 'MARKETING STRATEGIST',
      division: 'Marketing',
      level: 'staff',
      created_at: '2026-07-29T02:00:00.000Z',
    });
  });
});

describe('layeredRoleToWire', () => {
  it('emits snake_case with a string id', () => {
    const wire = layeredRoleToWire({
      id: '7',
      employeeId: '2409200431',
      role: 'od',
      enabled: true,
      createdAt: new Date('2026-07-29T02:00:00Z'),
    });
    expect(wire).toEqual({
      id: '7',
      employee_id: '2409200431',
      role: 'od',
      enabled: true,
      created_at: '2026-07-29T02:00:00.000Z',
    });
    expect(typeof wire.id).toBe('string');
  });
});

describe('credentialInfoToWire', () => {
  const c: auth.CredentialInfo = {
    employeeId: '2504240539',
    nama: 'NIKEN SEPTA ARISANDHY',
    email: 'arisandhyyy@gmail.com',
    divisi: 'BUSINESS DEVELOPMENT',
    jabatan: 'MARKETING STRATEGIST',
    hasPassword: true,
    mustChangePassword: true,
    lockedUntil: null,
    passwordChangedAt: new Date('2026-07-29T02:00:00Z'),
  };

  it('emits status only — never a hash or password field', () => {
    const wire = credentialInfoToWire(c) as unknown as Record<string, unknown>;
    expect(wire).toEqual({
      employee_id: '2504240539',
      nama: 'NIKEN SEPTA ARISANDHY',
      email: 'arisandhyyy@gmail.com',
      divisi: 'BUSINESS DEVELOPMENT',
      jabatan: 'MARKETING STRATEGIST',
      has_password: true,
      must_change_password: true,
      locked_until: null,
      password_changed_at: '2026-07-29T02:00:00.000Z',
    });
    // Credential material must never reach the wire.
    for (const key of Object.keys(wire)) {
      expect(key).not.toMatch(/pass(word)?_?hash|secret|token/i);
    }
    expect(JSON.stringify(wire)).not.toMatch(/\$2[aby]\$/);
  });

  it('a never-changed / never-locked credential renders nulls, not fake dates', () => {
    const wire = credentialInfoToWire({ ...c, passwordChangedAt: null, lockedUntil: null });
    expect(wire.password_changed_at).toBeNull();
    expect(wire.locked_until).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// O43 Fase 2 — the response shapes a route can serve while still blanking the
// page. Each block below locks a mismatch that WAS live, not a hypothetical.
// ---------------------------------------------------------------------------

describe('M0 attemptRowToWire (the Attempts table read res.data)', () => {
  const row: sales.AttemptListRow = {
    id: 'PRSP-202607-0001',
    leadId: 'LEAD-202607-0001',
    leadName: 'Alpha Digital',
    phoneNumber: '081200000001',
    source: 'Instagram Ads',
    ownerEmployeeId: '2409230432',
    ownerNama: 'BUDI SANTOSO',
    status: 'Qualified',
    claimedAt: new Date('2026-07-20T03:00:00Z'),
    createdAt: new Date('2026-07-19T02:00:00Z'),
  };

  it('maps every AttemptRow field to its snake_case wire key', () => {
    expect(attemptRowToWire(row)).toEqual({
      id: 'PRSP-202607-0001',
      lead_id: 'LEAD-202607-0001',
      lead_name: 'Alpha Digital',
      phone_number: '081200000001',
      source: 'Instagram Ads',
      owner_employee_id: '2409230432',
      owner_nama: 'BUDI SANTOSO',
      status: 'Qualified',
      claimed_at: '2026-07-20T03:00:00.000Z',
      created_at: '2026-07-19T02:00:00.000Z',
    });
  });

  it('carries phone_number and source — the two columns the port dropped', () => {
    const wire = attemptRowToWire(row);
    // The list rendered blank cells for both before the read model selected them.
    expect(wire.phone_number).toBe('081200000001');
    expect(wire.source).toBe('Instagram Ads');
  });

  it('emits no camelCase key', () => {
    for (const key of Object.keys(attemptRowToWire(row))) {
      expect(key).not.toMatch(/[A-Z]/);
    }
  });
});

describe('M0 attemptDetailToWire (O43 — the detail page reads 6 top-level keys)', () => {
  const detail: sales.AttemptDetail = {
    attempt: {
      id: 'PRSP-202607-0001',
      leadId: 'LEAD-202607-0001',
      ownerEmployeeId: '2409230432',
      ownerNama: 'BUDI SANTOSO',
      bersamaOwnerEmployeeId: null,
      bersamaOwnerNama: null,
      status: 'Negotiation',
      claimedAt: new Date('2026-07-20T03:00:00Z'),
      createdAt: new Date('2026-07-19T02:00:00Z'),
    },
    lead: {
      id: 'LEAD-202607-0001',
      leadName: 'Alpha Digital',
      phoneNumber: '081200000001',
      email: null,
      source: 'Instagram Ads',
      recordStatus: '[Prospect]',
      originCampaignId: 'CMP-202607-0001',
      lastTouchCampaignId: null,
      winningAttemptId: null,
    },
    qualifiedForm: {
      namaPic: 'Ibu Alpha',
      toko: 'Alpha Digital',
      kota: 'Jakarta',
      linkToko: 'https://shopee.co.id/alpha',
      kategori: 'Fashion',
      platform: 'Shopee',
      storeLink: null,
      gmvBaseline: '50000000',
      targetGmv: '80000000',
      marketingBudget: null,
      services: [{
        masterServiceId: 'MSL-202607-0001',
        masterVersionNo: 2,
        name: 'Meta Ads Management',
        quantity: '1',
        unit: 'bulan',
        pricingMode: 'flat',
        standardPrice: '9000000',
        inputAmount: null,
        subtotal: '9000000',
        commissionRule: '10% of standard price',
        durasiBulan: null,
        platform: 'Shopee',
        storeLink: null,
      }],
    },
    proposals: [{
      id: 'NEG-202607-0001',
      versionNo: 1,
      proposedBy: '2409230432',
      proposedByNama: 'BUDI SANTOSO',
      decisionNote: 'harga terlalu rendah',
      alasanNego: 'klien minta diskon volume',
      createdAt: new Date('2026-07-21T04:00:00Z'),
      lines: [{
        masterServiceId: 'MSL-202607-0001',
        name: 'Meta Ads Management',
        proposedPrice: '8000000',
        commissionRule: '10% of standard price',
        paymentTerms: null,
        durasiBulan: null,
        platform: 'Shopee',
        hargaStandar: '9000000',
      }],
    }],
    nqReasons: [],
    allowedTransitions: ['Closed-Lost', 'Negotiation - Approved'],
  };

  it('puts the detail at the TOP LEVEL, not under an `attempt` wrapper', () => {
    const wire = attemptDetailToWire(detail);
    // The route used to answer `{attempt: <whole detail>}`, so the page read
    // `data.attempt.id` and got the detail object instead of the attempt id.
    expect(wire.attempt.id).toBe('PRSP-202607-0001');
    expect(Object.keys(wire).sort()).toEqual([
      'allowed_transitions', 'attempt', 'lead', 'nq_reasons', 'proposals', 'qualified_form',
    ]);
  });

  it('maps the lead block — absent from the first port, so the header was empty', () => {
    expect(attemptDetailToWire(detail).lead).toEqual({
      id: 'LEAD-202607-0001',
      lead_name: 'Alpha Digital',
      phone_number: '081200000001',
      email: null,
      source: 'Instagram Ads',
      record_status: '[Prospect]',
      origin_campaign_id: 'CMP-202607-0001',
      last_touch_campaign_id: null,
      winning_attempt_id: null,
    });
  });

  it('maps the qualified form WITH its service lines', () => {
    const q = attemptDetailToWire(detail).qualified_form!;
    expect(q.nama_pic).toBe('Ibu Alpha');
    // The pricing table renders from these; the port had no services array.
    expect(q.services).toHaveLength(1);
    expect(q.services[0]).toEqual({
      master_service_id: 'MSL-202607-0001',
      master_version_no: 2,
      name: 'Meta Ads Management',
      quantity: '1',
      unit: 'bulan',
      pricing_mode: 'flat',
      standard_price: '9000000',
      input_amount: null,
      subtotal: '9000000',
      commission_rule: '10% of standard price',
      // FS-6b: the key is ALWAYS present, explicit null when no tenor was
      // chosen. A missing key is the O43 failure mode — the page reads
      // `undefined` and renders nothing, with the route still answering 200.
      durasi_bulan: null,
      platform: 'Shopee',
      store_link: null,
    });
  });

  it('maps the proposal history with its lines', () => {
    const [p] = attemptDetailToWire(detail).proposals;
    expect(p).toEqual({
      id: 'NEG-202607-0001',
      version_no: 1,
      proposed_by: '2409230432',
      proposed_by_nama: 'BUDI SANTOSO',
      decision_note: 'harga terlalu rendah',
      alasan_nego: 'klien minta diskon volume',
      created_at: '2026-07-21T04:00:00.000Z',
      lines: [{
        master_service_id: 'MSL-202607-0001',
        name: 'Meta Ads Management',
        proposed_price: '8000000',
        commission_rule: '10% of standard price',
        payment_terms: null,
        durasi_bulan: null,
        platform: 'Shopee',
        harga_standar: '9000000',
      }],
    });
  });

  it('sends an EXPLICIT null qualified_form, never a missing key', () => {
    const wire = attemptDetailToWire({ ...detail, qualifiedForm: null });
    expect(wire.qualified_form).toBeNull();
    // A missing key is what blanks the page — the whole point of O43.
    expect('qualified_form' in wire).toBe(true);
    expect(JSON.parse(JSON.stringify(wire))).toHaveProperty('qualified_form', null);
  });

  it('keeps the three list keys as arrays when empty, never null', () => {
    const wire = attemptDetailToWire({
      ...detail, proposals: [], nqReasons: [], allowedTransitions: [],
    });
    // The page maps over all three unguarded; null would throw, not render empty.
    expect(wire.proposals).toEqual([]);
    expect(wire.nq_reasons).toEqual([]);
    expect(wire.allowed_transitions).toEqual([]);
  });

  it('emits no camelCase key anywhere in the tree', () => {
    const json = JSON.stringify(attemptDetailToWire(detail));
    for (const key of JSON.stringify(Object.keys(JSON.parse(json))).match(/"[^"]+"/g) ?? []) {
      expect(key).not.toMatch(/[A-Z]/);
    }
    // Nested keys too: the qualified form and proposal lines are where the raw
    // camelCase used to leak through.
    expect(json).not.toMatch(/"(masterServiceId|proposedPrice|namaPic|versionNo)"/);
  });
});

describe('M5 financeScanResultToWire (the reminder-scan tally)', () => {
  const summary: finance.ScanSummary = {
    markedOverdue: 3,
    overdueNotified: 2,
    upcomingNotified: 5,
    contractFlagged: 1,
  };

  it('maps the three counters Go sends, at the top level', () => {
    expect(financeScanResultToWire(summary)).toEqual({
      overdue_flagged: 3,
      h3_reminders_sent: 5,
      contract_flags_raised: 1,
    });
  });

  it('reports overdue_flagged as transitions, not notifications', () => {
    // Go's OverdueFlagged counts installments actually moved to [Jatuh Tempo]
    // (`fireOverdue` returns true only then) = markedOverdue here. Reading
    // overdueNotified instead would under-report a re-scan, where rows are
    // flagged but already notified.
    expect(financeScanResultToWire(summary).overdue_flagged).toBe(3);
    expect(financeScanResultToWire({ ...summary, overdueNotified: 0 }).overdue_flagged).toBe(3);
  });

  it('adds no fourth key for the domain-only overdueNotified counter', () => {
    // Go has no such field; inventing one would be a field the PRD never defined.
    expect(Object.keys(financeScanResultToWire(summary))).toHaveLength(3);
  });
});

describe('M4 voidResultToWire (the void cascade report)', () => {
  const res: client.VoidResult = {
    serviceId: 'SVC-202607-0001',
    voidedBriefs: ['BRF-202607-0001', 'BRF-202607-0002'],
    skippedApprovedBriefs: ['BRF-202607-0003'],
  };

  it('maps all three keys to snake_case', () => {
    expect(voidResultToWire(res)).toEqual({
      service_id: 'SVC-202607-0001',
      voided_briefs: ['BRF-202607-0001', 'BRF-202607-0002'],
      skipped_approved_briefs: ['BRF-202607-0003'],
    });
  });

  it('reports the [Approved] briefs the void LEFT STANDING', () => {
    // "What did this void not undo" is the one thing the actor needs afterwards;
    // the route used to send the raw camelCase object, so it read `undefined`.
    expect(voidResultToWire(res).skipped_approved_briefs).toEqual(['BRF-202607-0003']);
  });

  it('keeps both lists as arrays when nothing matched', () => {
    const wire = voidResultToWire({ ...res, voidedBriefs: [], skippedApprovedBriefs: [] });
    expect(wire.voided_briefs).toEqual([]);
    expect(wire.skipped_approved_briefs).toEqual([]);
  });
});

describe('demo task wire mappers (S0-12 reference vertical)', () => {
  const task: demo.Task = {
    id: 'DEMO-202607-0001',
    title: 'Contoh task',
    description: 'Deskripsi',
    division: 'Creative',
    status: '[In Progress]',
    createdBy: '2409230432',
    createdAt: new Date('2026-07-19T02:00:00Z'),
  };
  const trail: audit.AuditEntry[] = [{
    entityType: 'demo_task',
    entityId: 'DEMO-202607-0001',
    actorEmployeeId: '2409230432',
    action: 'status_changed',
    beforeJson: { status: '[To Do]' },
    afterJson: { status: '[In Progress]' },
    createdAt: new Date('2026-07-19T03:00:00Z'),
  }];

  it('maps the task to snake_case', () => {
    expect(demoTaskToWire(task)).toEqual({
      id: 'DEMO-202607-0001',
      title: 'Contoh task',
      description: 'Deskripsi',
      division: 'Creative',
      status: '[In Progress]',
      created_by: '2409230432',
      created_at: '2026-07-19T02:00:00.000Z',
    });
  });

  it('sends all THREE detail keys the page destructures', () => {
    const wire = demoTaskDetailToWire(task, ['[Submitted]'], trail);
    // The page does `const {task, allowed_transitions, audit} = detail` and then
    // reads `allowed_transitions.length` — a `{task}`-only body threw a
    // TypeError, so the page crashed rather than merely rendering empty.
    expect(Object.keys(wire).sort()).toEqual(['allowed_transitions', 'audit', 'task']);
    expect(wire.allowed_transitions).toEqual(['[Submitted]']);
    expect(wire.audit).toHaveLength(1);
    expect(wire.audit[0].actor_employee_id).toBe('2409230432');
  });

  it('keeps allowed_transitions and audit as arrays on a terminal task', () => {
    const wire = demoTaskDetailToWire(task, [], []);
    expect(wire.allowed_transitions).toEqual([]);
    expect(wire.audit).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// M6C plan gate — the boundary that was actually broken (found by HTTP walk).
// ---------------------------------------------------------------------------
describe('M6C assignmentSummaryFromWire (the inbound half of the boundary)', () => {
  it('translates snake_case wire keys into the domain camelCase shape', () => {
    // The bug this locks: the plan-gate routes handed the raw body through, so
    // `divisiPic`/`hasilDiharapkan` arrived undefined and a de-escalation that
    // DID carry a complete GB-8 summary was rejected as incomplete.
    expect(
      assignmentSummaryFromWire({
        deliverable: '40 foto produk',
        deadline: '2026-09-05',
        divisi_pic: 'Creative',
        hasil_diharapkan: 'listing 12 SKU Pareto',
      }),
    ).toEqual({
      deliverable: '40 foto produk',
      deadline: '2026-09-05',
      divisiPic: 'Creative',
      hasilDiharapkan: 'listing 12 SKU Pareto',
    });
  });

  it('returns null for a missing or non-object value', () => {
    expect(assignmentSummaryFromWire(null)).toBeNull();
    expect(assignmentSummaryFromWire(undefined)).toBeNull();
    expect(assignmentSummaryFromWire('bukan objek')).toBeNull();
  });

  it('maps a partial summary to blanks, so the domain GB-8 check rejects it', () => {
    // Deliberately NOT throwing here: the BI message belongs to the domain, and
    // silently defaulting to blanks means the completeness check still fires.
    expect(assignmentSummaryFromWire({ deliverable: '40 foto' })).toEqual({
      deliverable: '40 foto',
      deadline: '',
      divisiPic: '',
      hasilDiharapkan: '',
    });
  });
});

describe('M6C planGateToWire', () => {
  const gate = {
    serviceId: 'SVC-202608-0002',
    tierKatalog: 'ditentukan_am' as const,
    divisiTerlibat: ['Ads'],
    deliverable: '3 kampanye',
    kuotaPerPeriode: null,
    durasiBulan: 3,
    berulang: false,
    nilaiPerBulan: '12000000.00',
    targetJenis: 'roas' as const,
    targetNilai: '5.00',
    sequenceDependency: false,
    laporanPeriodik: true,
    floorPrice: null,
    pemicuKeras: [{ kode: 'target_numerik', label: 'Target angka', dasar: 'target ROAS' }],
    pemicuLunak: [],
    configVersionNo: 1,
    rekomendasi: 'butuh_plan' as const,
    keputusanAm: 'butuh_plan' as const,
    kesesuaian: 'sesuai' as const,
    alasan: null,
    pemantauanAlternatif: null,
    tanggalTinjauUlang: '2026-09-15',
    ringkasanPenugasan: null,
    planId: null,
    decidedBy: 'EMP-0002',
    decidedAt: '2026-08-06T00:00:00.000Z',
  };

  it('sends every optional field as an EXPLICIT null, never an absent key (O43)', () => {
    const w = planGateToWire(gate);
    for (const key of [
      'kuota_per_periode', 'floor_price', 'alasan', 'pemantauan_alternatif',
      'ringkasan_penugasan', 'plan_id',
    ]) {
      expect(Object.prototype.hasOwnProperty.call(w, key), `missing key ${key}`).toBe(true);
      expect(w[key as keyof typeof w]).toBeNull();
    }
  });

  it('passes the STORED triggers through rather than recomputing them (§10)', () => {
    const w = planGateToWire(gate);
    expect(w.pemicu_keras).toEqual(gate.pemicuKeras);
    expect(w.config_version_no).toBe(1);
  });

  it('renders the GB-8 summary in snake_case when present', () => {
    const w = planGateToWire({
      ...gate,
      ringkasanPenugasan: {
        deliverable: '40 foto', deadline: '2026-09-05',
        divisiPic: 'Creative', hasilDiharapkan: 'listing 12 SKU',
      },
    });
    expect(w.ringkasan_penugasan).toEqual({
      deliverable: '40 foto',
      deadline: '2026-09-05',
      divisi_pic: 'Creative',
      hasil_diharapkan: 'listing 12 SKU',
    });
  });
});

describe('strategiFieldVisibilityToWire (A-10 / Rule 16)', () => {
  it('renames the two derived keys the page reads to decide what is locked', () => {
    // `shape-parity` proves the FE declares these keys; it cannot prove they
    // carry the right values. `dapat_diubah` is the one that matters: reading
    // the wrong source here would render a hard-internal field with a live
    // switch, and the AM would only find out from a 403 after ticking it.
    expect(
      strategiFieldVisibilityToWire({
        fieldId: 'A-10',
        visibilitas: 'Internal Saja',
        tier: 'hard_internal',
        dapatDiubah: false,
        diubahOleh: null,
        diubahPada: null,
      }),
    ).toEqual({
      field_id: 'A-10',
      visibilitas: 'Internal Saja',
      tier: 'hard_internal',
      dapat_diubah: false,
      diubah_oleh: null,
      diubah_pada: null,
    });
  });

  it('sends the stamp explicitly rather than omitting it', () => {
    // House rule for this boundary: a MISSING key is more dangerous than a null
    // one, because the FE reads it as "never touched" instead of "unknown".
    const w = strategiFieldVisibilityToWire({
      fieldId: 'A-3',
      visibilitas: 'Bagikan ke Klien',
      tier: 'default_internal',
      dapatDiubah: true,
      diubahOleh: 'EMP-001',
      diubahPada: '2026-08-09T03:00:00.000Z',
    });
    expect(w.diubah_oleh).toBe('EMP-001');
    expect(w.diubah_pada).toBe('2026-08-09T03:00:00.000Z');
    expect(Object.keys(w).sort()).toEqual(
      ['dapat_diubah', 'diubah_oleh', 'diubah_pada', 'field_id', 'tier', 'visibilitas'].sort(),
    );
  });
});
