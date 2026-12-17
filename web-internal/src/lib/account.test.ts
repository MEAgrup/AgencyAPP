/**
 * Onboarding-step derivation (M6 §2 / §4 Rule 5 / §5 Rule 3 & 5).
 *
 * This is the table the AM's queue renders its call-to-action from. It decides
 * only WHICH BUTTON to show — the server still owns what is allowed — so the
 * assertions below encode the same gate ORDER the write paths enforce
 * (`createStrategy` / `guardBriefCreation` / `createBrief` in
 * packages/domain/src/account.ts). If those move, this file should fail.
 */
import { describe, expect, it } from 'vitest';
import { DIVISI_KERJA } from './divisions';
import {
  BRIEF_DIVISIONS,
  briefDivisionLabel,
  SERVICE_AWAITING_ONBOARDING,
  SERVICE_BRIEFED,
  SERVICE_IN_EXECUTION,
  SERVICE_STRATEGY_APPROVED,
  SERVICE_VOIDED,
  STRATEGY_APPROVED,
  STRATEGY_DRAFTING,
  STRATEGY_SUBMITTED,
  buildAdvertiserAssignments,
  canAssignIntakeAdvertiser,
  canAssignIntakeKol,
  canEditClientProfile,
  filterServiceQueueGroups,
  groupServiceQueueByClient,
  matchesIntakeSearch,
  needsOnboarding,
  nextOnboardingStep,
  type IntakeClient,
  type ServiceQueueRow,
} from './account';
import { paginate } from './table-pager';
import type { Role } from './types';

function role(over: Partial<Role> = {}): Role {
  return { division: 'Creative', level: 'staff', od: false, director: false, ...over };
}

function svc(over: Partial<ServiceQueueRow> = {}): ServiceQueueRow {
  return {
    service_id: 'SVC-202608-0001',
    client_id: 'CLI-202608-0001',
    toko: 'Alpha Digital',
    nama_pic: 'PIC',
    name: 'TikTok Shop Full Management',
    status: SERVICE_AWAITING_ONBOARDING,
    requires_strategy_plan: true,
    pinned_requires_strategy_plan: true,
    overridden: false,
    plan_tier: 'plan_wajib',
    gate_decision: null,
    plan_determination_pending: false,
    assigned_am_id: 'EMP-0002',
    strategy_id: null,
    strategy_status: null,
    strategi_id: null,
    strategi_status: null,
    contract_id: null,
    brief_count: 0,
    client_target_gmv: '20000000.00',
    released_to_account_at: '2026-08-01T00:00:00Z',
    riset_awal_selesai: true,
    ...over,
  };
}

describe('plan-gated path (§4)', () => {
  it('starts at "draft the Plan" — the step that had no UI door at all', () => {
    expect(nextOnboardingStep(svc()).kind).toBe('draft_strategy');
  });

  it('LSEB-48: tanpa Riset Awal, langkah berikutnya menyebut Riset Awal (bukan Buat Strategi)', () => {
    const step = nextOnboardingStep(svc({ riset_awal_selesai: false }));
    expect(step.kind).toBe('draft_strategy');
    expect(step.label).toBe('Selesaikan Riset Awal dulu');
    expect(nextOnboardingStep(svc()).label).toBe('Buat Strategy & Plan');
  });

  it('LSEB-48: layanan Direct tidak menunggu Riset Awal — langsung Buat Brief', () => {
    const step = nextOnboardingStep(
      svc({ requires_strategy_plan: false, pinned_requires_strategy_plan: false, plan_tier: 'tanpa_plan', riset_awal_selesai: false }),
    );
    expect(step.kind).toBe('create_brief');
  });

  it('asks the AM to submit a Plan still in [Strategy Drafting]', () => {
    const step = nextOnboardingStep(
      svc({ strategy_id: 'STR-202608-0001', strategy_status: STRATEGY_DRAFTING }),
    );
    expect(step.kind).toBe('submit_strategy');
  });

  it('waits (no AM action) while the Plan sits with the SPV', () => {
    const step = nextOnboardingStep(
      svc({ strategy_id: 'STR-202608-0001', strategy_status: STRATEGY_SUBMITTED }),
    );
    expect(step.kind).toBe('await_approval');
  });

  it('unlocks Brief creation only once the Service itself reached [Strategy Approved]', () => {
    const approved = svc({
      status: SERVICE_STRATEGY_APPROVED,
      strategy_id: 'STR-202608-0001',
      strategy_status: STRATEGY_APPROVED,
    });
    expect(nextOnboardingStep(approved).kind).toBe('create_brief');
  });

  it('never offers Brief creation while plan-gated and un-drafted (§5 Rule 5)', () => {
    // The server would reject it with
    // [layanan ini wajib memiliki Strategy & Plan yang disetujui sebelum dibuatkan Brief];
    // the UI must not invite the click in the first place.
    expect(nextOnboardingStep(svc()).kind).not.toBe('create_brief');
  });
});

describe('Direct path (§5 Rule 3)', () => {
  it('goes straight to Brief creation, with no Plan step', () => {
    const step = nextOnboardingStep(svc({ requires_strategy_plan: false, pinned_requires_strategy_plan: false }));
    expect(step.kind).toBe('create_brief');
  });

  it('follows the EFFECTIVE gate, not the MSL pin (M6-OA-1 override)', () => {
    // Pinned Yes, overridden to No for this engagement → Direct.
    const direct = svc({ requires_strategy_plan: false, pinned_requires_strategy_plan: true, overridden: true });
    expect(nextOnboardingStep(direct).kind).toBe('create_brief');
    // Pinned No, overridden to Yes → plan-gated.
    const gated = svc({ requires_strategy_plan: true, pinned_requires_strategy_plan: false, overridden: true });
    expect(nextOnboardingStep(gated).kind).toBe('draft_strategy');
  });
});

describe('past onboarding', () => {
  it('switches to monitoring once Briefs exist', () => {
    expect(nextOnboardingStep(svc({ status: SERVICE_BRIEFED, brief_count: 2 })).kind).toBe('monitor');
    expect(nextOnboardingStep(svc({ status: SERVICE_IN_EXECUTION, brief_count: 2 })).kind).toBe('monitor');
  });

  it('offers nothing on a voided Service (M4-OA-5)', () => {
    expect(nextOnboardingStep(svc({ status: SERVICE_VOIDED })).kind).toBe('none');
  });
});

describe('needsOnboarding — the queue filter', () => {
  it('keeps every step that still needs the AM, including "waiting on SPV"', () => {
    expect(needsOnboarding(svc())).toBe(true);
    expect(needsOnboarding(svc({ strategy_id: 'STR-1', strategy_status: STRATEGY_SUBMITTED }))).toBe(true);
    expect(needsOnboarding(svc({ status: SERVICE_STRATEGY_APPROVED }))).toBe(true);
  });

  it('drops dispatched and voided Services', () => {
    expect(needsOnboarding(svc({ status: SERVICE_BRIEFED }))).toBe(false);
    expect(needsOnboarding(svc({ status: SERVICE_VOIDED }))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Module 6C — the middle tier must be ANSWERED before anything else (Rule 1).
// ---------------------------------------------------------------------------
describe('plan-gate determination (M6C Rule 1)', () => {
  it('asks for the determination first, ahead of every other step', () => {
    // The trap this guards: `requires_strategy_plan` is false for an unanswered
    // `ditentukan_am` Service, so a check that looked at the flag first would
    // read it as Direct and offer a Brief the server always rejects.
    const step = nextOnboardingStep(
      svc({
        plan_tier: 'ditentukan_am',
        requires_strategy_plan: false,
        pinned_requires_strategy_plan: false,
        plan_determination_pending: true,
      }),
    );
    expect(step.kind).toBe('determine_plan');
  });

  it('moves on to the Plan once the AM answered "butuh_plan"', () => {
    const step = nextOnboardingStep(
      svc({
        plan_tier: 'ditentukan_am',
        requires_strategy_plan: true,
        pinned_requires_strategy_plan: false,
        gate_decision: 'butuh_plan',
        plan_determination_pending: false,
      }),
    );
    expect(step.kind).toBe('draft_strategy');
  });

  it('goes straight to Brief once the AM answered "tanpa_plan"', () => {
    const step = nextOnboardingStep(
      svc({
        plan_tier: 'ditentukan_am',
        requires_strategy_plan: false,
        pinned_requires_strategy_plan: false,
        gate_decision: 'tanpa_plan',
        plan_determination_pending: false,
      }),
    );
    expect(step.kind).toBe('create_brief');
  });

  it('counts an unanswered determination as onboarding work', () => {
    expect(
      needsOnboarding(
        svc({
          plan_tier: 'ditentukan_am',
          requires_strategy_plan: false,
          plan_determination_pending: true,
        }),
      ),
    ).toBe(true);
  });

  it('never asks for a determination on the two locked tiers', () => {
    expect(nextOnboardingStep(svc({ plan_tier: 'plan_wajib' })).kind).toBe('draft_strategy');
    expect(
      nextOnboardingStep(
        svc({ plan_tier: 'tanpa_plan', requires_strategy_plan: false, pinned_requires_strategy_plan: false }),
      ).kind,
    ).toBe('create_brief');
  });
});

describe('canEditClientProfile (mirrors domain client.canEditProfile — M4-OA-4)', () => {
  it('admits Account Lead, OD, and Director', () => {
    expect(canEditClientProfile(role({ division: 'Account', level: 'spv' }))).toBe(true);
    expect(canEditClientProfile(role({ od: true }))).toBe(true);
    expect(canEditClientProfile(role({ director: true }))).toBe(true);
  });

  it('denies Account staff (non-lead) and null', () => {
    expect(canEditClientProfile(role({ division: 'Account', level: 'staff' }))).toBe(false);
    expect(canEditClientProfile(null)).toBe(false);
  });
});

/**
 * A-3 — the STRG- path in the queue label.
 *
 * The defect these guard: `strategy_id` (the legacy STR- row) is null on the
 * decided path and always will be, so reading it alone made the queue tell the
 * AM to "Buat Strategy & Plan" for an agreement whose Strategi was already
 * `Aktif` — every visit, forever. The label is the AM's whole instruction on
 * that screen; getting it wrong sends them to a form that is done.
 */
describe('A-3 — STRG- path (nextOnboardingStep)', () => {
  const strg = (status: string) =>
    svc({ strategi_id: 'STRG-202609-0001', strategi_status: status });

  it('asks the AM to submit a Draft (and a Draft Revisi) — not to create one', () => {
    expect(nextOnboardingStep(strg('Draft')).kind).toBe('submit_strategy');
    expect(nextOnboardingStep(strg('Draft')).label).toContain('Strategi');
    expect(nextOnboardingStep(strg('Draft Revisi')).kind).toBe('submit_strategy');
  });

  it('waits on the SPV while Diajukan', () => {
    expect(nextOnboardingStep(strg('Diajukan')).kind).toBe('await_approval');
  });

  it('THE FIX: an Aktif Strategi reads as briefable, never as "buat Strategy"', () => {
    expect(nextOnboardingStep(strg('Aktif')).kind).toBe('create_brief');
  });

  it('takes precedence over the legacy STR- pair — which stays null on this path', () => {
    // Both records present is the transition state; the STRG- is the live one.
    const both = svc({
      strategi_id: 'STRG-202609-0001',
      strategi_status: 'Aktif',
      strategy_id: 'STR-202608-0001',
      strategy_status: STRATEGY_DRAFTING,
    });
    expect(nextOnboardingStep(both).kind).toBe('create_brief');
  });

  it('falls back to the STR- path when there is no Strategi at all', () => {
    expect(nextOnboardingStep(svc({ strategi_id: null })).kind).toBe('draft_strategy');
  });

  it('asks for a new one when the Strategi is expired or superseded', () => {
    expect(nextOnboardingStep(strg('Kedaluwarsa')).kind).toBe('draft_strategy');
    expect(nextOnboardingStep(strg('Diarsipkan')).kind).toBe('draft_strategy');
  });

  it('still puts the M6C determination FIRST — an unanswered tier is not "buat Strategi"', () => {
    expect(
      nextOnboardingStep(
        svc({
          plan_tier: 'ditentukan_am',
          plan_determination_pending: true,
          requires_strategy_plan: false,
          strategi_id: 'STRG-202609-0001',
          strategi_status: 'Aktif',
        }),
      ).kind,
    ).toBe('determine_plan');
  });
});

describe('groupServiceQueueByClient — Antrean Layanan Klien grouping', () => {
  it('keeps a single-Service client as its own one-row group', () => {
    const groups = groupServiceQueueByClient([svc()]);
    expect(groups).toHaveLength(1);
    expect(groups[0].rows).toHaveLength(1);
  });

  it('groups several Services of the same client together, in first-appearance order', () => {
    const rows = [
      svc({ service_id: 'SVC-202609-0020', client_id: 'CLI-202609-0017', name: 'Bridge MEAGO — Account' }),
      svc({ service_id: 'SVC-202609-0021', client_id: 'CLI-202609-0017', name: 'Bridge MEAGO — Creative' }),
      svc({ service_id: 'SVC-202609-0022', client_id: 'CLI-202609-0017', name: 'Bridge MEAGO — Store Operation' }),
    ];
    const groups = groupServiceQueueByClient(rows);
    expect(groups).toHaveLength(1);
    expect(groups[0].clientId).toBe('CLI-202609-0017');
    expect(groups[0].rows.map((r) => r.service_id)).toEqual([
      'SVC-202609-0020',
      'SVC-202609-0021',
      'SVC-202609-0022',
    ]);
  });

  it('does not merge different clients, and preserves the order clients first appear in', () => {
    const rows = [
      svc({ service_id: 'SVC-1', client_id: 'CLI-A', toko: 'Toko A' }),
      svc({ service_id: 'SVC-2', client_id: 'CLI-B', toko: 'Toko B' }),
      svc({ service_id: 'SVC-3', client_id: 'CLI-A', toko: 'Toko A' }),
    ];
    const groups = groupServiceQueueByClient(rows);
    expect(groups.map((g) => g.clientId)).toEqual(['CLI-A', 'CLI-B']);
    expect(groups[0].rows.map((r) => r.service_id)).toEqual(['SVC-1', 'SVC-3']);
    expect(groups[1].rows.map((r) => r.service_id)).toEqual(['SVC-2']);
  });

  it('returns an empty list for an empty queue', () => {
    expect(groupServiceQueueByClient([])).toEqual([]);
  });
});

// Request Head of Account 4 Nov 2026 — picker Divisi Tujuan di form Buat Brief.
describe('BRIEF_DIVISIONS (picker Divisi Tujuan)', () => {
  it('memuat AI Optimizer dan Store Operation (Administrative Assistant)', () => {
    expect(BRIEF_DIVISIONS).toContain('AI Optimizer');
    expect(BRIEF_DIVISIONS).toContain('Store Operation');
  });

  it('himpunan bagian DIVISI_KERJA — tak menawarkan divisi yang ditolak server', () => {
    const kerja = new Set<string>(DIVISI_KERJA);
    for (const d of BRIEF_DIVISIONS) expect(kerja.has(d)).toBe(true);
  });

  it('label Store Operation = Administrative Assistant; nilainya tetap nama registry', () => {
    expect(briefDivisionLabel('Store Operation')).toBe('Administrative Assistant (Store Operation)');
    expect(briefDivisionLabel('AI Optimizer')).toBe('AI Optimizer');
    expect(briefDivisionLabel('Creative')).toBe('Creative');
  });
});

// ---------------------------------------------------------------------------
// Search + pagination antrean /account (feedback Yulianti, 6 Des 2026)
// ---------------------------------------------------------------------------

function intakeRow(over: Partial<IntakeClient> = {}): IntakeClient {
  return {
    client_id: 'CLI-202610-0001',
    nama_pic: 'TJE HIAN',
    toko: '@sajira_shop',
    kota: 'Tangerang',
    kategori: 'Fashion',
    service_count: 1,
    services: [{ service_id: 'SVC-202609-0012', name: 'Komisi', assigned_advertiser_id: '', assigned_advertiser_nama: '' }],
    released_to_account_at: null,
    assigned_kol_id: '',
    assigned_kol_nama: '',
    ...over,
  };
}

describe('matchesIntakeSearch — Antrean Intake (Belum Ditugaskan)', () => {
  const c = intakeRow();
  it('cocok ke toko dan nama PIC, case-insensitive + trim', () => {
    expect(matchesIntakeSearch(c, 'SAJIRA')).toBe(true);
    expect(matchesIntakeSearch(c, '  tje hian ')).toBe(true);
  });
  it('bonus: Client ID dan Service ID yang ditempel', () => {
    expect(matchesIntakeSearch(c, 'cli-202610-0001')).toBe(true);
    expect(matchesIntakeSearch(c, 'SVC-202609-0012')).toBe(true);
  });
  it('tidak cocok ke kota/kategori (bukan nama klien)', () => {
    expect(matchesIntakeSearch(c, 'tangerang')).toBe(false);
  });
  it('kata kunci kosong = semua', () => {
    expect(matchesIntakeSearch(c, '')).toBe(true);
  });
});

describe('filterServiceQueueGroups — Antrean Layanan Klien', () => {
  const linda1 = svc({
    service_id: 'SVC-202608-0013',
    client_id: 'CLI-L',
    toko: 'lindahijab.id',
    nama_pic: 'Linda',
    name: 'GMV Max',
    status: SERVICE_AWAITING_ONBOARDING,
  });
  const linda2 = svc({
    service_id: 'SVC-202609-0024',
    client_id: 'CLI-L',
    toko: 'lindahijab.id',
    nama_pic: 'Linda',
    name: 'SHOPEE BOOSTER BASIC',
    status: SERVICE_IN_EXECUTION,
  });
  const radja = svc({
    service_id: 'SVC-202609-0030',
    client_id: 'CLI-R',
    toko: 'radjakolam',
    nama_pic: 'Radja',
    name: 'Komisi',
    status: SERVICE_VOIDED,
  });
  const rows = [linda1, linda2, radja];

  it('urutan: toggle dulu — Perlu Dikelola membuang layanan yang tinggal dipantau', () => {
    const groups = filterServiceQueueGroups(rows, 'onboarding', '');
    expect(groups.map((g) => g.clientId)).toEqual(['CLI-L']);
    expect(groups[0].rows.map((r) => r.service_id)).toEqual(['SVC-202608-0013']);
  });

  it('Semua + tanpa kata kunci = semua klien, tergrup', () => {
    const groups = filterServiceQueueGroups(rows, 'all', '');
    expect(groups.map((g) => [g.clientId, g.rows.length])).toEqual([
      ['CLI-L', 2],
      ['CLI-R', 1],
    ]);
  });

  it('cocok di LEVEL KLIEN: satu layanan cocok ⇒ seluruh layanan klien itu (yang lolos toggle) ikut', () => {
    const groups = filterServiceQueueGroups(rows, 'all', 'shopee booster');
    expect(groups).toHaveLength(1);
    expect(groups[0].rows.map((r) => r.service_id)).toEqual(['SVC-202608-0013', 'SVC-202609-0024']);
  });

  it('search berlaku BERSAMA toggle: layanan yang tidak lolos toggle tidak dimunculkan lagi', () => {
    // "booster" hanya ada di layanan In Execution, yang tidak lolos "Perlu Dikelola".
    expect(filterServiceQueueGroups(rows, 'onboarding', 'booster')).toEqual([]);
    expect(filterServiceQueueGroups(rows, 'onboarding', 'radja')).toEqual([]);
    expect(filterServiceQueueGroups(rows, 'all', 'radja').map((g) => g.clientId)).toEqual(['CLI-R']);
  });

  it('cocok ke toko, PIC, Client ID, Service ID', () => {
    expect(filterServiceQueueGroups(rows, 'all', 'LINDAHIJAB')).toHaveLength(1);
    expect(filterServiceQueueGroups(rows, 'all', 'radja')[0].clientId).toBe('CLI-R');
    expect(filterServiceQueueGroups(rows, 'all', 'cli-r')[0].clientId).toBe('CLI-R');
    expect(filterServiceQueueGroups(rows, 'all', 'SVC-202609-0030')[0].clientId).toBe('CLI-R');
  });

  it('pagination per GRUP klien: klien multi-layanan tidak terbelah di dua halaman', () => {
    // 12 klien; klien ke-10 punya 3 layanan. Dengan 10/halaman, halaman 1 = 10 GRUP
    // (12 baris layanan), dan ketiga layanan klien ke-10 ada utuh di halaman 1.
    const many: ServiceQueueRow[] = [];
    for (let i = 1; i <= 12; i++) {
      const n = i === 10 ? 3 : 1;
      for (let j = 1; j <= n; j++) {
        many.push(
          svc({
            client_id: `CLI-${i}`,
            toko: `Toko ${i}`,
            service_id: `SVC-${i}-${j}`,
            status: SERVICE_AWAITING_ONBOARDING,
          }),
        );
      }
    }
    const groups = filterServiceQueueGroups(many, 'all', '');
    const p1 = paginate(groups, 1, 10);
    expect(p1.items).toHaveLength(10);
    expect(p1.total).toBe(12);
    expect(p1.items[9].clientId).toBe('CLI-10');
    expect(p1.items[9].rows).toHaveLength(3);
    const p2 = paginate(groups, 2, 10);
    expect(p2.items.map((g) => g.clientId)).toEqual(['CLI-11', 'CLI-12']);
  });
});

// ---------------------------------------------------------------------------
// LSEB-52 — Assign Advertiser (per layanan) & Assign KOL (per klien) di
// Antrean Intake (request Yulianti 14 Des 2026).
// ---------------------------------------------------------------------------

describe('LSEB-52 gerbang tombol Assign Advertiser / Assign KOL', () => {
  const r = (over: Partial<Role>): Role => ({ division: '', level: '', od: false, director: false, ...over });
  it('Director: keduanya', () => {
    expect(canAssignIntakeAdvertiser(r({ director: true }))).toBe(true);
    expect(canAssignIntakeKol(r({ director: true }))).toBe(true);
  });
  it('SPV Account + Ads + KOL (Yulianti) — TANPA ganti Divisi aktif', () => {
    const yuli = r({ division: 'Account', level: 'spv', spv_divisi_tambahan: ['Ads', 'KOL', 'AI Optimizer'] });
    expect(canAssignIntakeAdvertiser(yuli)).toBe(true);
    expect(canAssignIntakeKol(yuli)).toBe(true);
  });
  it('Divisi aktif diganti ke Ads: role.division = Ads, cakupan tetap dihitung', () => {
    const aktifAds = r({ division: 'Ads', level: 'spv', spv_divisi_tambahan: ['Ads', 'KOL'] });
    expect(canAssignIntakeKol(aktifAds, ['Account', 'Ads', 'KOL'])).toBe(true);
    expect(canAssignIntakeAdvertiser(aktifAds, ['Account', 'Ads', 'KOL'])).toBe(true);
  });
  it('SPV Account murni: Advertiser ya (= Tetapkan PIC Ads), KOL tidak', () => {
    const spvAcc = r({ division: 'Account', level: 'spv' });
    expect(canAssignIntakeAdvertiser(spvAcc)).toBe(true);
    expect(canAssignIntakeKol(spvAcc)).toBe(false);
  });
  it('SPV KOL murni: KOL ya, Advertiser tidak', () => {
    const spvKol = r({ division: 'KOL', level: 'spv' });
    expect(canAssignIntakeKol(spvKol)).toBe(true);
    expect(canAssignIntakeAdvertiser(spvKol)).toBe(false);
  });
  it('staff / lead / OD: tidak keduanya', () => {
    for (const role of [r({ division: 'Account', level: 'staff' }), r({ division: 'Ads', level: 'lead' }), r({ od: true }), null]) {
      expect(canAssignIntakeAdvertiser(role)).toBe(false);
      expect(canAssignIntakeKol(role)).toBe(false);
    }
  });
});

describe('LSEB-52 buildAdvertiserAssignments', () => {
  const svcs = [{ service_id: 'SVC-1' }, { service_id: 'SVC-2' }];
  it('Satu PIC untuk semua layanan → setiap layanan advertiser yang sama', () => {
    expect(buildAdvertiserAssignments(svcs, 'satu', 'EMP-A', {})).toEqual([
      { service_id: 'SVC-1', advertiser_id: 'EMP-A' },
      { service_id: 'SVC-2', advertiser_id: 'EMP-A' },
    ]);
  });
  it('Satu PIC belum dipilih → kosong', () => {
    expect(buildAdvertiserAssignments(svcs, 'satu', '', {})).toEqual([]);
  });
  it('Per layanan → hanya layanan yang dipilih, advertiser berbeda boleh', () => {
    expect(buildAdvertiserAssignments(svcs, 'per_layanan', 'EMP-A', { 'SVC-2': 'EMP-B' })).toEqual([
      { service_id: 'SVC-2', advertiser_id: 'EMP-B' },
    ]);
    expect(buildAdvertiserAssignments(svcs, 'per_layanan', '', { 'SVC-1': 'EMP-A', 'SVC-2': 'EMP-B' })).toEqual([
      { service_id: 'SVC-1', advertiser_id: 'EMP-A' },
      { service_id: 'SVC-2', advertiser_id: 'EMP-B' },
    ]);
  });
});
