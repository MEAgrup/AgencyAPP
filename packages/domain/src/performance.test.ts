/**
 * Tests for M14 Team Performance (performance.ts).
 *
 * - Unit: the pure KPI-Profile scoring core (§4 worked example, OA-1 Speed
 *   transform, OA-2 cap, Rule-6 redistribution, modifier clamp both directions,
 *   0..100 bounding, all-excluded → "—", the diagnostic unweighted row).
 * - Integration (skipped unless DATABASE_URL is set): the §4 Kenny end-to-end
 *   snapshot (profile 86.4 / modifier +2 / final 88.4), the PerformancePublished
 *   fire-once emission + idempotency, storage immutability, the AM CHR-average
 *   profile with redistribution, the placeholder-target flag, visibility (Rule 7)
 *   + scan gate, the team rollup (Rule 5 simple average), and the config Σ=100
 *   validation + Director-only gate.
 *
 * Isolation note (parallel test files share the DB): the monthly sweep scores
 * ALL role-mapped active staff, so assertions are made per-STAFF (the specific
 * snapshot / notification for our unique fixtures), never on the global
 * snapshotsMade tally. performance_snapshots + client_health_snapshots are
 * append-only (no-delete triggers) so cleanup TRUNCATEs them.
 */
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import { permission } from '@cdps/core';
import { createClient, type Sql } from '@cdps/db';
import {
  boundFinal,
  clampModifier,
  COMP_CHR_AVERAGE,
  COMP_CREATOR_COUNT,
  COMP_GMV_IMPACT,
  COMP_KECEPATAN_REVIEW_AM,
  COMP_NOTE_COMPLIANCE,
  COMP_OPTIMIZATION_ACTIVITY,
  COMP_PLAN_PERIODE_DISCIPLINE,
  COMP_BRAND_DECK_DISCIPLINE,
  COMP_RECAP_DISCIPLINE,
  COMP_ROAS_ATTAINMENT,
  COMP_SOURCING_TURNAROUND,
  COMP_SPEED_SCORE,
  ForbiddenError,
  getSnapshot,
  NotFoundError,
  ROLE_ADS,
  ROLE_SALES,
  canManageWeights,
  COMP_SALES_CLOSING_RATIO,
  COMP_SALES_KLIEN_MIN_KONTRAK,
  COMP_SALES_OMZET,
  COMP_SALES_SCOUTING_CLOSING,
  DEFAULT_WEIGHTS_MARKER,
  listWeights,
  SALES_DEFAULT_WEIGHTS,
  runScan,
  runSnapshotJob,
  scoreDisplay,
  scoreProfile,
  setTarget,
  setWeights,
  teamRollup,
  transformSpeed,
  ValidationError,
  type Actor,
  type Component,
} from './performance';

// ---------------------------------------------------------------------------
// Actors.
// ---------------------------------------------------------------------------

const adsStaff = (id: string): Actor => ({ employeeId: id, divisi: 'Ads', role: permission.makeRole({ division: 'Ads', level: 'staff' }) });
const adsLead = (id = 'ZZ-ALEAD'): Actor => ({ employeeId: id, divisi: 'Ads', role: permission.makeRole({ division: 'Ads', level: 'lead' }) });
const director = (id = 'ZZ-DIR'): Actor => ({ employeeId: id, divisi: 'Management', role: permission.makeRole({ director: true }) });
const odActor = (id = 'ZZ-OD'): Actor => ({ employeeId: id, divisi: 'Management', role: permission.makeRole({ od: true }) });

// ---------------------------------------------------------------------------
// Unit — the pure scoring core (mirrors profile_test.go).
// ---------------------------------------------------------------------------

/** The seeded §2 Rule 2 Ads weights. */
const adsWeights: Record<string, number> = {
  speed_score: 25, roas_attainment: 30, gmv_impact: 25, optimization_activity: 20,
};

const compByName = (comps: Component[], name: string): Component | undefined => comps.find((c) => c.name === name);

describe('pure scoring core', () => {
  it('§4 Kenny worked example: profile 86.4, modifier +2, final 88.4', () => {
    const cands = [
      { name: COMP_SPEED_SCORE, included: true, raw: transformSpeed(95), reason: '', diagnostic: false },
      { name: COMP_ROAS_ATTAINMENT, included: true, raw: 88, reason: '', diagnostic: false },
      { name: COMP_GMV_IMPACT, included: true, raw: 80, reason: '', diagnostic: false },
      { name: COMP_OPTIMIZATION_ACTIVITY, included: true, raw: 75, reason: '', diagnostic: false },
    ];
    const { comps, profile, profileOk } = scoreProfile(adsWeights, cands);
    expect(profileOk).toBe(true);
    expect(profile).toBeCloseTo(86.4, 3);
    // No redistribution when all present — effective weights equal base.
    for (const c of comps) {
      expect(c.effectiveWeight).toBeCloseTo(c.baseWeight, 3);
    }
    const modValue = clampModifier(84);
    expect(modValue).toBeCloseTo(2, 3);
    const final = boundFinal(profile, { present: true, value: modValue, sourceComponent: 'roas_attainment', sourceClients: [], rawAverage: 84 });
    expect(final).toBeCloseTo(88.4, 3);
  });

  it('OA-1 Speed transform: 100 at/under SLA, 200−x above, floored 0', () => {
    const cases: [number, number][] = [
      [50, 100], [100, 100], [100.01, 99.99], [120, 80], [150, 50], [200, 0], [250, 0],
    ];
    for (const [input, want] of cases) {
      expect(transformSpeed(input)).toBeCloseTo(want, 3);
    }
  });

  it('OA-2 cap: raw-value normalization capped at 100, raw preserved', () => {
    const { comps, profile, profileOk } = scoreProfile({ speed_score: 100 }, [
      { name: COMP_SPEED_SCORE, included: true, raw: 150, reason: '', diagnostic: false },
    ]);
    expect(profileOk).toBe(true);
    expect(profile).toBeCloseTo(100, 3);
    expect(comps[0].capped).toBe(100);
    expect(comps[0].raw).toBe(150); // uncapped raw preserved
  });

  it('Rule 6 redistribution: a missing component spreads its weight over the rest', () => {
    const cands = [
      { name: COMP_SPEED_SCORE, included: true, raw: 100, reason: '', diagnostic: false },
      { name: COMP_ROAS_ATTAINMENT, included: true, raw: 90, reason: '', diagnostic: false },
      { name: COMP_GMV_IMPACT, included: false, raw: 0, reason: 'no data', diagnostic: false },
      { name: COMP_OPTIMIZATION_ACTIVITY, included: true, raw: 60, reason: '', diagnostic: false },
    ];
    const { comps, profile } = scoreProfile(adsWeights, cands);
    const eff = Object.fromEntries(comps.map((c) => [c.name, c.effectiveWeight]));
    expect(eff[COMP_SPEED_SCORE]).toBeCloseTo(100 / 3, 3);
    expect(eff[COMP_ROAS_ATTAINMENT]).toBeCloseTo(40, 3);
    expect(eff[COMP_OPTIMIZATION_ACTIVITY]).toBeCloseTo(80 / 3, 3);
    expect(eff[COMP_GMV_IMPACT]).toBeCloseTo(0, 3);
    // Weighted = (100×25 + 90×30 + 60×20)/75 = 85.333.
    expect(profile).toBeCloseTo(6400 / 75, 3);
  });

  it('modifier clamp both directions (±10)', () => {
    expect(clampModifier(80)).toBeCloseTo(0, 3);
    expect(clampModifier(84)).toBeCloseTo(2, 3);
    expect(clampModifier(100)).toBeCloseTo(10, 3);
    expect(clampModifier(120)).toBeCloseTo(10, 3);
    expect(clampModifier(60)).toBeCloseTo(-10, 3);
    expect(clampModifier(40)).toBeCloseTo(-10, 3);
    expect(clampModifier(70)).toBeCloseTo(-5, 3);
  });

  it('final bounded 0..100 (Rule 4); all-excluded → null → "—"', () => {
    expect(boundFinal(98, { present: false, value: 10, sourceComponent: '', sourceClients: [], rawAverage: null })).toBeCloseTo(100, 3);
    expect(boundFinal(3, { present: false, value: -10, sourceComponent: '', sourceClients: [], rawAverage: null })).toBeCloseTo(0, 3);
    expect(boundFinal(null, { present: false, value: 0, sourceComponent: '', sourceClients: [], rawAverage: null })).toBeNull();
    expect(scoreDisplay(null)).toBe('—');
  });

  it('all-excluded → profileOk false', () => {
    const cands = [COMP_SPEED_SCORE, COMP_ROAS_ATTAINMENT, COMP_GMV_IMPACT, COMP_OPTIMIZATION_ACTIVITY].map((name) => ({
      name, included: false, raw: 0, reason: 'x', diagnostic: false,
    }));
    expect(scoreProfile(adsWeights, cands).profileOk).toBe(false);
  });

  it('AM profile: avg CHR 50% weight dominates', () => {
    const w = { chr_average: 50, complaint_resolution_speed: 25, revision_escalation_rate: 25 };
    const { profile, profileOk } = scoreProfile(w, [
      { name: COMP_CHR_AVERAGE, included: true, raw: 84, reason: '', diagnostic: false },
      { name: 'complaint_resolution_speed', included: true, raw: 100, reason: '', diagnostic: false },
      { name: 'revision_escalation_rate', included: true, raw: 80, reason: '', diagnostic: false },
    ]);
    expect(profileOk).toBe(true);
    expect(profile).toBeCloseTo(87, 3); // 0.5×84 + 0.25×100 + 0.25×80
  });

  it('LT-32/LT-33: a weight-0 component NEVER shifts the profile, whether included or excluded (bobot nol invariant)', () => {
    // Mirrors the "AM profile" fixture above (§2 Rule 2 profile) plus the new
    // M16 §6.4 component `kecepatan_review_am`, registered at weight 0
    // (DECISIONS.md 2026-08-28 / migration 20260830040000). Uji wajib §8
    // "Bobot nol" — the profile must come out byte-identical to the
    // three-component AM whether the new component is present and INCLUDED
    // (with some arbitrary raw value) or EXCLUDED (no target configured yet).
    const weights = { chr_average: 45, complaint_resolution_speed: 22.5, revision_escalation_rate: 22.5, recap_discipline: 10, kecepatan_review_am: 0 };
    const base = [
      { name: 'chr_average', included: true, raw: 85, reason: '', diagnostic: false },
      { name: 'revision_escalation_rate', included: true, raw: 100, reason: '', diagnostic: false },
    ];
    const without = scoreProfile(weights, base);
    const withIncluded = scoreProfile(weights, [...base, { name: 'kecepatan_review_am', included: true, raw: 40, reason: '', diagnostic: false }]);
    const withExcluded = scoreProfile(weights, [...base, { name: 'kecepatan_review_am', included: false, raw: 0, reason: 'target belum dikonfigurasi', diagnostic: false }]);
    expect(withIncluded.profileOk).toBe(true);
    expect(withIncluded.profile).toBeCloseTo(without.profile, 9);
    expect(withExcluded.profile).toBeCloseTo(without.profile, 9);
    const kra = withIncluded.comps.find((c) => c.name === 'kecepatan_review_am')!;
    expect(kra.effectiveWeight).toBe(0); // weight 0 ⇒ zero contribution however it normalizes
  });

  it('diagnostic component reported, unweighted', () => {
    const { comps, profile, profileOk } = scoreProfile({ creator_count: 100 }, [
      { name: COMP_CREATOR_COUNT, included: true, raw: 50, reason: '', diagnostic: false },
      { name: COMP_SOURCING_TURNAROUND, included: true, raw: 12.5, reason: '', diagnostic: true },
    ]);
    expect(profileOk).toBe(true);
    expect(profile).toBeCloseTo(50, 3); // diagnostic ignored
    const diag = compByName(comps, COMP_SOURCING_TURNAROUND)!;
    expect(diag.diagnostic).toBe(true);
    expect(diag.effectiveWeight).toBe(0);
    expect(diag.raw).toBe(12.5);
    expect(diag.capped).toBeNull(); // no sub-score
  });

  // D-14 (RM-9a): the 5% Weekly-Note Compliance slice was carved PROPORTIONALLY.
  // The invariant that keeps the change safe: when the new component is EXCLUDED
  // (an AM/division with no recap that period), Rule-6 redistribution renormalises
  // the survivors back to EXACTLY the pre-carve proportions — so a period with no
  // recap data scores identically to before D-14.
  it('D-14: proportional carve — excluding the new component restores pre-carve proportions', () => {
    // Ads after RM-9a: 23.75/28.5/23.75/19 + note_compliance 5.
    const w = { speed_score: 23.75, roas_attainment: 28.5, gmv_impact: 23.75, optimization_activity: 19, note_compliance: 5 };
    const cands = [
      { name: COMP_SPEED_SCORE, included: true, raw: transformSpeed(95), reason: '', diagnostic: false },
      { name: COMP_ROAS_ATTAINMENT, included: true, raw: 88, reason: '', diagnostic: false },
      { name: COMP_GMV_IMPACT, included: true, raw: 80, reason: '', diagnostic: false },
      { name: COMP_OPTIMIZATION_ACTIVITY, included: true, raw: 75, reason: '', diagnostic: false },
      { name: COMP_NOTE_COMPLIANCE, included: false, raw: 0, reason: 'no recap', diagnostic: false },
    ];
    const { comps, profile } = scoreProfile(w, cands);
    const eff = Object.fromEntries(comps.map((c) => [c.name, c.effectiveWeight]));
    // Renormalised survivors == the pre-carve 25/30/25/20 exactly.
    expect(eff[COMP_SPEED_SCORE]).toBeCloseTo(25, 6);
    expect(eff[COMP_ROAS_ATTAINMENT]).toBeCloseTo(30, 6);
    expect(eff[COMP_GMV_IMPACT]).toBeCloseTo(25, 6);
    expect(eff[COMP_OPTIMIZATION_ACTIVITY]).toBeCloseTo(20, 6);
    expect(eff[COMP_NOTE_COMPLIANCE]).toBe(0); // excluded
    // …and therefore the profile is identical to the pre-D-14 §4 Kenny value.
    expect(profile).toBeCloseTo(86.4, 3);
  });

  // When the new component IS present it carries its 5% (division) / 10% (AM) with
  // no redistribution — the ordinary weighted case.
  it('D-14: recap_discipline weighted at 10% when present (AM profile)', () => {
    const w = { chr_average: 45, complaint_resolution_speed: 22.5, revision_escalation_rate: 22.5, recap_discipline: 10 };
    const { comps, profile, profileOk } = scoreProfile(w, [
      { name: COMP_CHR_AVERAGE, included: true, raw: 80, reason: '', diagnostic: false },
      { name: 'complaint_resolution_speed', included: true, raw: 100, reason: '', diagnostic: false },
      { name: 'revision_escalation_rate', included: true, raw: 100, reason: '', diagnostic: false },
      { name: COMP_RECAP_DISCIPLINE, included: true, raw: 50, reason: '', diagnostic: false },
    ]);
    expect(profileOk).toBe(true);
    // 0.45×80 + 0.225×100 + 0.225×100 + 0.10×50 = 36 + 22.5 + 22.5 + 5 = 86.
    expect(profile).toBeCloseTo(86, 3);
    const rd = compByName(comps, COMP_RECAP_DISCIPLINE)!;
    expect(rd.baseWeight).toBe(10);
    expect(rd.effectiveWeight).toBeCloseTo(10, 6);
  });

  // LT-1 (pemilik/COO 2026-08-29, migrasi 20260901010000): `kecepatan_review_am`
  // carved PROPORTIONALLY out of the post-D-14 AM profile at 10%. Same safety
  // invariant as D-14 — an AM with no review-speed data that period scores
  // EXACTLY as they did before LT-1.
  const AM_WEIGHTS_LT1 = {
    chr_average: 40.5,
    complaint_resolution_speed: 20.25,
    revision_escalation_rate: 20.25,
    recap_discipline: 9,
    kecepatan_review_am: 10,
  };

  it('LT-1: the AM profile still sums to 100 after the carve', () => {
    expect(Object.values(AM_WEIGHTS_LT1).reduce((a, b) => a + b, 0)).toBeCloseTo(100, 9);
  });

  it('LT-1: proportional carve — excluding kecepatan_review_am restores the pre-LT-1 profile', () => {
    const base = [
      { name: COMP_CHR_AVERAGE, included: true, raw: 80, reason: '', diagnostic: false },
      { name: 'complaint_resolution_speed', included: true, raw: 100, reason: '', diagnostic: false },
      { name: 'revision_escalation_rate', included: true, raw: 100, reason: '', diagnostic: false },
      { name: COMP_RECAP_DISCIPLINE, included: true, raw: 50, reason: '', diagnostic: false },
    ];
    const { comps, profile } = scoreProfile(AM_WEIGHTS_LT1, [
      ...base,
      { name: COMP_KECEPATAN_REVIEW_AM, included: false, raw: 0, reason: 'no portfolio task', diagnostic: false },
    ]);
    const eff = Object.fromEntries(comps.map((c) => [c.name, c.effectiveWeight]));
    // Renormalised survivors == the pre-LT-1 45/22.5/22.5/10 exactly.
    expect(eff[COMP_CHR_AVERAGE]).toBeCloseTo(45, 6);
    expect(eff['complaint_resolution_speed']).toBeCloseTo(22.5, 6);
    expect(eff['revision_escalation_rate']).toBeCloseTo(22.5, 6);
    expect(eff[COMP_RECAP_DISCIPLINE]).toBeCloseTo(10, 6);
    expect(eff[COMP_KECEPATAN_REVIEW_AM]).toBe(0);
    // …and therefore the identical profile to the D-14 case above: 86.
    expect(profile).toBeCloseTo(86, 3);
  });

  it('LT-1: kecepatan_review_am carries its 10% when present', () => {
    const { comps, profile, profileOk } = scoreProfile(AM_WEIGHTS_LT1, [
      { name: COMP_CHR_AVERAGE, included: true, raw: 80, reason: '', diagnostic: false },
      { name: 'complaint_resolution_speed', included: true, raw: 100, reason: '', diagnostic: false },
      { name: 'revision_escalation_rate', included: true, raw: 100, reason: '', diagnostic: false },
      { name: COMP_RECAP_DISCIPLINE, included: true, raw: 50, reason: '', diagnostic: false },
      { name: COMP_KECEPATAN_REVIEW_AM, included: true, raw: 0, reason: '', diagnostic: false },
    ]);
    expect(profileOk).toBe(true);
    // 0.405×80 + 0.2025×100 + 0.2025×100 + 0.09×50 + 0.10×0 = 32.4+20.25+20.25+4.5 = 77.4.
    // The pre-LT-1 profile for the same AM was 86 — an AM who never opens a
    // brief on time now visibly loses those points. That is the whole point.
    expect(profile).toBeCloseTo(77.4, 3);
    const kra = compByName(comps, COMP_KECEPATAN_REVIEW_AM)!;
    expect(kra.baseWeight).toBe(10);
    expect(kra.effectiveWeight).toBeCloseTo(10, 6);
  });

  // X-12 (pemilik 2026-09-29 "jalankan rekomendasi", migrasi 20261212010000):
  // `plan_periode_discipline` carved PROPORTIONALLY out of the post-LT-1 AM
  // profile at 10%, from ALL five existing components (never singled out of
  // kecepatan_review_am — X-12's own guardrail). Same safety invariant as
  // D-14/LT-1: an AM with no Plan period due that period scores EXACTLY as
  // they did before X-12.
  const AM_WEIGHTS_X12 = {
    chr_average: 36.45,
    complaint_resolution_speed: 18.225,
    revision_escalation_rate: 18.225,
    recap_discipline: 8.1,
    kecepatan_review_am: 9,
    plan_periode_discipline: 10,
  };

  it('X-12: the AM profile still sums to 100 after the carve', () => {
    expect(Object.values(AM_WEIGHTS_X12).reduce((a, b) => a + b, 0)).toBeCloseTo(100, 9);
  });

  it('X-12: proportional carve — excluding plan_periode_discipline restores the pre-X12 profile', () => {
    const { comps, profile } = scoreProfile(AM_WEIGHTS_X12, [
      { name: COMP_CHR_AVERAGE, included: true, raw: 80, reason: '', diagnostic: false },
      { name: 'complaint_resolution_speed', included: true, raw: 100, reason: '', diagnostic: false },
      { name: 'revision_escalation_rate', included: true, raw: 100, reason: '', diagnostic: false },
      { name: COMP_RECAP_DISCIPLINE, included: true, raw: 50, reason: '', diagnostic: false },
      { name: COMP_KECEPATAN_REVIEW_AM, included: true, raw: 0, reason: '', diagnostic: false },
      { name: COMP_PLAN_PERIODE_DISCIPLINE, included: false, raw: 0, reason: 'no Plan periode due', diagnostic: false },
    ]);
    const eff = Object.fromEntries(comps.map((c) => [c.name, c.effectiveWeight]));
    // Renormalised survivors == the pre-X12 40.5/20.25/20.25/9/10 exactly.
    expect(eff[COMP_CHR_AVERAGE]).toBeCloseTo(40.5, 6);
    expect(eff['complaint_resolution_speed']).toBeCloseTo(20.25, 6);
    expect(eff['revision_escalation_rate']).toBeCloseTo(20.25, 6);
    expect(eff[COMP_RECAP_DISCIPLINE]).toBeCloseTo(9, 6);
    expect(eff[COMP_KECEPATAN_REVIEW_AM]).toBeCloseTo(10, 6);
    expect(eff[COMP_PLAN_PERIODE_DISCIPLINE]).toBe(0);
    // …and therefore the identical profile to the LT-1 case above: 77.4.
    expect(profile).toBeCloseTo(77.4, 3);
  });

  it('X-12: plan_periode_discipline carries its 10% when present', () => {
    const { comps, profile, profileOk } = scoreProfile(AM_WEIGHTS_X12, [
      { name: COMP_CHR_AVERAGE, included: true, raw: 80, reason: '', diagnostic: false },
      { name: 'complaint_resolution_speed', included: true, raw: 100, reason: '', diagnostic: false },
      { name: 'revision_escalation_rate', included: true, raw: 100, reason: '', diagnostic: false },
      { name: COMP_RECAP_DISCIPLINE, included: true, raw: 50, reason: '', diagnostic: false },
      { name: COMP_KECEPATAN_REVIEW_AM, included: true, raw: 0, reason: '', diagnostic: false },
      { name: COMP_PLAN_PERIODE_DISCIPLINE, included: true, raw: 0, reason: '', diagnostic: false },
    ]);
    expect(profileOk).toBe(true);
    // 0.3645×80 + 0.18225×100 + 0.18225×100 + 0.081×50 + 0.09×0 + 0.10×0
    // = 29.16+18.225+18.225+4.05 = 69.66.
    expect(profile).toBeCloseTo(69.66, 3);
    const pd = compByName(comps, COMP_PLAN_PERIODE_DISCIPLINE)!;
    expect(pd.baseWeight).toBe(10);
    expect(pd.effectiveWeight).toBeCloseTo(10, 6);
  });

  // M22 Fase 5 (pemilik 2026-11-26, migrasi 20261231020000): `brand_deck_discipline`
  // 10% dipotong PROPORSIONAL ×0,90 dari profil pasca-X-12. Invariant yang sama:
  // AM tanpa kewajiban Brand Analysis jatuh tempo menskor PERSIS seperti sebelum M22.
  const AM_WEIGHTS_M22 = {
    chr_average: 32.805,
    complaint_resolution_speed: 16.4025,
    revision_escalation_rate: 16.4025,
    recap_discipline: 7.29,
    kecepatan_review_am: 8.1,
    plan_periode_discipline: 9,
    brand_deck_discipline: 10,
  };
  const kandidatM22 = (bd: { included: boolean; raw: number }) => [
    { name: COMP_CHR_AVERAGE, included: true, raw: 80, reason: '', diagnostic: false },
    { name: 'complaint_resolution_speed', included: true, raw: 100, reason: '', diagnostic: false },
    { name: 'revision_escalation_rate', included: true, raw: 100, reason: '', diagnostic: false },
    { name: COMP_RECAP_DISCIPLINE, included: true, raw: 50, reason: '', diagnostic: false },
    { name: COMP_KECEPATAN_REVIEW_AM, included: true, raw: 0, reason: '', diagnostic: false },
    { name: COMP_PLAN_PERIODE_DISCIPLINE, included: true, raw: 0, reason: '', diagnostic: false },
    { name: COMP_BRAND_DECK_DISCIPLINE, included: bd.included, raw: bd.raw, reason: '', diagnostic: false },
  ];

  it('M22: profil AM tetap berjumlah 100 sesudah carve', () => {
    expect(Object.values(AM_WEIGHTS_M22).reduce((a, b) => a + b, 0)).toBeCloseTo(100, 9);
  });

  it('M22: tanpa kewajiban jatuh tempo → brand_deck_discipline dikecualikan, skor = profil X-12 (69.66)', () => {
    const { comps, profile } = scoreProfile(AM_WEIGHTS_M22, kandidatM22({ included: false, raw: 0 }));
    expect(compByName(comps, COMP_BRAND_DECK_DISCIPLINE)!.effectiveWeight).toBe(0);
    expect(compByName(comps, COMP_PLAN_PERIODE_DISCIPLINE)!.effectiveWeight).toBeCloseTo(10, 6);
    expect(profile).toBeCloseTo(69.66, 3);
  });

  it('M22: brand_deck_discipline membawa 10% saat ada kewajiban (0% tepat waktu menurunkan skor)', () => {
    const nol = scoreProfile(AM_WEIGHTS_M22, kandidatM22({ included: true, raw: 0 }));
    const penuh = scoreProfile(AM_WEIGHTS_M22, kandidatM22({ included: true, raw: 100 }));
    // 0.9 × 69.66 = 62.694; + 10 bila semua tepat waktu.
    expect(nol.profile).toBeCloseTo(62.694, 3);
    expect(penuh.profile).toBeCloseTo(72.694, 3);
    expect(compByName(nol.comps, COMP_BRAND_DECK_DISCIPLINE)!.baseWeight).toBe(10);
  });
});

// ---------------------------------------------------------------------------
// Integration.
// ---------------------------------------------------------------------------

const URL = process.env.DATABASE_URL;
const describeDb = describe.skipIf(!URL);
let sql: Sql;
if (URL) {
  sql = createClient(URL);
}

// Fixed clock: WIB 2026-07-17 → most-recently CLOSED month = June 2026.
const nowJul = new Date('2026-07-17T05:00:00Z');
const JUNE = '202606';

let seq = 0;
const uid = (p: string): string => `${p}-ZZ-${Date.now() % 100000}-${seq++}`;

async function insEmployee(id: string, divisi: string, jabatan: string): Promise<void> {
  await sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
    values (${id}, ${id}, ${id + '@mea.id'}, ${divisi}, ${jabatan}, true, 'ZZ-TEST') on conflict (employee_id) do nothing`;
}
async function insRoleMapping(divisi: string, jabatan: string, division: string, level: string): Promise<void> {
  await sql`insert into role_mappings (divisi, jabatan, division, level, created_by)
    values (${divisi}, ${jabatan}, ${division}, ${level}, 'ZZ-TEST') on conflict (divisi, jabatan) do nothing`;
}
async function insClient(id: string, amId: string): Promise<void> {
  await sql`
    insert into clients (id, nama_pic, toko, kota, link_toko, kategori, gmv_baseline, target_gmv,
      total_sales, sales_pic_id, commission_payment_pic_id, released_to_account_at, assigned_am_id, created_by)
    values (${id}, 'PIC', ${id}, 'Bandung', 'link', 'Fashion', '0.00', '0.00', '0.00',
      'ZZ-BUDI', 'ZZ-BUDI', now(), ${amId}, 'ZZ-TEST')`;
}
async function insService(id: string, clientId: string): Promise<void> {
  await sql`
    insert into services (id, client_id, master_service_id, master_version_no, name,
      standard_price, commission_rule, status, requires_strategy_plan, created_by)
    values (${id}, ${clientId}, 'MSV-X', 1, 'Full Mgmt', '10000000.00', 'rule', '[In Execution]', false, 'ZZ-TEST')`;
}
async function insAudit(entityType: string, entityId: string, action: string, at: Date): Promise<void> {
  await sql`insert into audit_log (entity_type, entity_id, actor_employee_id, action, created_by, created_at)
    values (${entityType}, ${entityId}, 'system', ${action}, 'system', ${at})`;
}
/** An Ads Brief-as-task assigned to pic, [Approved] within SLA in June. */
async function insAdsBrief(id: string, svcId: string, pic: string, sla: number, turnaroundH: number): Promise<void> {
  await sql`insert into briefs (id, service_id, title, status, assigned_division, assigned_pic, sla_target_hours, created_by)
    values (${id}, ${svcId}, 'B', '[Approved]', 'Ads', ${pic}, ${sla}, 'ZZ-TEST')`;
  const start = new Date('2026-06-10T00:00:00Z');
  await insAudit('brief', id, 'transition:[To Do]->[In Progress]', start);
  await insAudit('brief', id, 'transition:[In Review]->[Approved]', new Date(start.getTime() + turnaroundH * 3_600_000));
}
async function insAdCampaign(id: string, briefId: string, clientId: string, targetKpi: string): Promise<void> {
  await sql`insert into ad_campaigns (id, brief_id, client_id, platform, objective, budget, start_date, end_date, target_kpi, status, created_by)
    values (${id}, ${briefId}, ${clientId}, 'Shopee Ads', 'Conversion', '100000000.00', '2026-06-01', '2026-12-31', ${targetKpi}, '[Active]', 'ZZ-TEST')`;
}
async function insMetricEntry(id: string, campaignId: string, periodStart: string, spend: string, gmv: string): Promise<void> {
  await sql`insert into metric_entries (id, campaign_id, period_start, period_end, spend, gmv, entry_method, entered_by, created_by)
    values (${id}, ${campaignId}, ${periodStart}, ${periodStart}, ${spend}, ${gmv}, 'Manual', 'system', 'ZZ-TEST')`;
}
async function insOptimization(id: string, campaignId: string, actor: string, at: Date): Promise<void> {
  await sql`insert into optimization_logs (id, campaign_id, change_type, before_value, after_value, reason, actor, created_at, created_by)
    values (${id}, ${campaignId}, 'Budget', 'a', 'b', 'r', ${actor}, ${at}, 'ZZ-TEST')`;
}
async function insCHRSnapshot(id: string, clientId: string, final: number, componentsJson: string): Promise<void> {
  await sql`insert into client_health_snapshots (id, client_id, period_start, period_end, final_health_score, band, roas_toggle_state, components_json, computed_by)
    values (${id}, ${clientId}, '2026-06-01', '2026-06-30', ${final}, 'Watch', true, ${componentsJson}::jsonb, 'system')`;
}
/** A weekly recap for `clientId`, week beginning `monday` (WIB), with a chosen close state (D-14). */
async function insRecap(
  id: string, clientId: string, monday: string, isoWeek: number, status: string, forced: boolean,
): Promise<void> {
  await sql`insert into weekly_result_recap
      (id, client_id, iso_year, iso_week, minggu_mulai, minggu_akhir, status, pernah_ditutup_otomatis, created_by)
    values (${id}, ${clientId}, 2026, ${isoWeek}, ${monday}, ${monday}::date + 6, ${status}, ${forced}, 'ZZ-TEST')`;
}
/** Record that `divisi` touched a recap that week (a wrr_divisi row — "owes a note"). */
async function insWrrDivisi(recapId: string, divisi: string): Promise<void> {
  await sql`insert into wrr_divisi (recap_id, divisi, created_by) values (${recapId}, ${divisi}, 'ZZ-TEST')`;
}
/**
 * X-12: a Plan periode seeded directly at a terminal status (`Ditutup` /
 * `Ditutup Otomatis`), bypassing the state machine — same test-only pattern
 * as `insRecap`. `lingkup='klien'` (contract_id/strategi_id NULL) keeps the
 * fixture minimal; `am_periode_discipline` only reads client_id/tanggal_akhir/
 * status, never lingkup. `periodeNo` must be distinct per client
 * (`uq_plan_periode_klien`) — the caller picks it, same as `insRecap`'s
 * caller picks a distinct `isoWeek`.
 */
async function insPlanPeriode(
  id: string, clientId: string, periodeNo: number, tanggalAkhir: string, status: string,
): Promise<void> {
  await sql`insert into plan
      (id, lingkup, client_id, periode_no, tanggal_mulai, tanggal_akhir, jumlah_minggu, status, created_by)
    values (${id}, 'klien', ${clientId}, ${periodeNo}, ${tanggalAkhir}::date - 27, ${tanggalAkhir}::date, 4, ${status}, 'ZZ-TEST')`;
}
/** Record that `divisi` filed its mandatory weekly note (RM-8) for a recap. */
async function insCatatanDivisi(recapId: string, divisi: string): Promise<void> {
  await sql`insert into wrr_catatan_divisi (recap_id, divisi, catatan, created_by) values (${recapId}, ${divisi}, 'ok', 'ZZ-TEST')`;
}
async function setTargetRow(roleType: string, comp: string, periodStart: string, target: number, placeholder: boolean, staffId = '*'): Promise<void> {
  await sql`insert into perf_period_targets (role_type, component, staff_id, period_start, target_value, is_placeholder, updated_by)
    values (${roleType}, ${comp}, ${staffId}, ${periodStart}, ${target}, ${placeholder}, 'ZZ-TEST')
    on conflict (role_type, component, staff_id, period_start) do update set target_value = excluded.target_value, is_placeholder = excluded.is_placeholder, updated_by = 'ZZ-TEST'`;
}

/** Builds the §4 Kenny worked example under a unique staff id; returns that id + its client. */
async function kennyFixture(): Promise<{ kenny: string; client: string }> {
  const kenny = uid('EMP-KENNY');
  const client = uid('CLI-K');
  const svc = uid('SVC-K');
  const brief = uid('BRF-K');
  const camp = uid('ADC-K');
  await insEmployee(kenny, 'Ads', 'ZZ-Ads-Spec');
  await insRoleMapping('Ads', 'ZZ-Ads-Spec', 'Ads', 'staff');
  await insEmployee('ZZ-AM-K', 'Account', 'ZZ-AM-Jab');
  await insClient(client, 'ZZ-AM-K');
  await insService(svc, client);
  // Speed: Ads brief approved within SLA (5h / 10h = 50% → transform 100).
  await insAdsBrief(brief, svc, kenny, 10, 5);
  // ROAS: target 5, period ROAS 4.4 (spend 100M, gmv 440M) → 88. gmvSum = 440M.
  await insAdCampaign(camp, brief, client, 'ROAS 5');
  await insMetricEntry(uid('MTR-K'), camp, '2026-06-05', '100000000.00', '440000000.00');
  // Optimization: 15 logs in June, actor Kenny.
  for (let i = 0; i < 15; i++) {
    await insOptimization(uid('OPT-K'), camp, kenny, new Date('2026-06-12T00:00:00Z'));
  }
  // June-specific NON-placeholder targets tuned to the §4 illustrative sub-scores:
  //   GMV Impact = 440M / 550M × 100 = 80; Optimization = 15 / 20 × 100 = 75.
  await setTargetRow(ROLE_ADS, COMP_GMV_IMPACT, '2026-06-01', 550000000, false);
  await setTargetRow(ROLE_ADS, COMP_OPTIMIZATION_ACTIVITY, '2026-06-01', 20, false);
  // Modifier source: client June CHR snapshot with ROAS Attainment sub-score 84.
  await insCHRSnapshot(uid('CHR'), client, 84, '[{"name":"roas_attainment","included":true,"capped":84}]');
  return { kenny, client };
}

afterAll(async () => {
  if (sql) await sql.end();
});
afterEach(async () => {
  if (!sql) return;
  // performance_snapshots + client_health_snapshots are append-only (no-delete
  // triggers): TRUNCATE bypasses the row triggers. They are M14-only tables so no
  // other test file depends on their contents.
  await sql`truncate table performance_snapshots`;
  await sql`truncate table client_health_snapshots`;
  await sql`delete from optimization_logs where created_by like 'ZZ-%'`;
  await sql`delete from metric_entries where created_by like 'ZZ-%'`;
  await sql`delete from ad_campaigns where created_by like 'ZZ-%'`;
  await sql`delete from creator_bookings where created_by like 'ZZ-%'`;
  await sql`delete from complaints where created_by like 'ZZ-%'`;
  await sql`delete from assets where created_by like 'ZZ-%'`;
  await sql`delete from briefs where created_by like 'ZZ-%'`;
  await sql`delete from services where created_by like 'ZZ-%'`;
  await sql`delete from contracts where created_by like 'ZZ-%'`;
  // D-14 recap fixtures: wrr_catatan_divisi is append-only (no-delete guard) so
  // TRUNCATE bypasses it; then the ZZ recaps delete-cascades wrr_divisi/metrik/
  // catatan. Both before `clients` (weekly_result_recap FK-references clients).
  await sql`truncate table wrr_catatan_divisi`;
  await sql`delete from weekly_result_recap where created_by like 'ZZ-%'`;
  // X-12 fixture (fk_plan_client references clients) — before `clients` below.
  await sql`delete from plan where created_by like 'ZZ-%'`;
  await sql`delete from clients where created_by like 'ZZ-%'`;
  await sql`delete from employees where created_by like 'ZZ-%'`;
  await sql`delete from role_mappings where created_by like 'ZZ-%'`;
  await sql`delete from perf_period_targets where updated_by like 'ZZ-%'`;
});

describeDb('§4 worked example end to end', () => {
  it('Kenny June snapshot: profile 86.4, modifier +2, final 88.4, full breakdown', async () => {
    const { kenny } = await kennyFixture();
    await runSnapshotJob(sql, nowJul);

    const snap = await getSnapshot(sql, director(), kenny, JUNE);
    expect(snap.roleType).toBe(ROLE_ADS);
    expect(snap.profileScore).toBeCloseTo(86.4, 2);
    expect(snap.modifier.present).toBe(true);
    expect(snap.modifier.value).toBeCloseTo(2, 3);
    expect(snap.finalScore).toBeCloseTo(88.4, 2);
    // Full breakdown mandatory (Rule 8): every weighted sub-score present.
    const wants: Record<string, number> = { speed_score: 100, roas_attainment: 88, gmv_impact: 80, optimization_activity: 75 };
    for (const [name, want] of Object.entries(wants)) {
      const c = compByName(snap.components, name)!;
      expect(c.included).toBe(true);
      expect(c.raw).toBeCloseTo(want, 2);
    }
    // Modifier source client recorded (§5.1).
    expect(snap.modifier.sourceClients).toHaveLength(1);
    // Real (non-placeholder) targets used → flag false.
    expect(snap.targetsPlaceholder).toBe(false);
  });
});

describeDb('T-1 (O9): per-staff target overrides role default', () => {
  // Kenny (Ads) logs 15 optimizations in June. The role-default June target is 20
  // → optimization_activity = 15/20×100 = 75 (the §4 baseline). A per-staff row
  // must win over that role default, component by component.
  it('exact-staff + exact-period beats role-default: optimization_activity 75 → 100', async () => {
    const { kenny } = await kennyFixture();
    // Per-staff override: Kenny's June optimization target = 15 → 15/15×100 = 100.
    await setTargetRow(ROLE_ADS, COMP_OPTIMIZATION_ACTIVITY, '2026-06-01', 15, false, kenny);
    await runSnapshotJob(sql, nowJul);

    const snap = await getSnapshot(sql, director(), kenny, JUNE);
    const opt = compByName(snap.components, COMP_OPTIMIZATION_ACTIVITY)!;
    expect(opt.included).toBe(true);
    expect(opt.raw).toBeCloseTo(100, 2);
    // GMV Impact still resolves to the role default (unchanged) → 80.
    expect(compByName(snap.components, COMP_GMV_IMPACT)!.raw).toBeCloseTo(80, 2);
  });

  // Staff outranks period: a staff-specific target for "all periods" (sentinel)
  // must beat a role-default target for the exact month.
  it('exact-staff + default-period beats role-default + exact-period', async () => {
    const { kenny } = await kennyFixture();
    // Kenny sentinel-period optimization target = 30 → 15/30×100 = 50; the role
    // default June-exact target (20 → 75) must NOT win.
    await setTargetRow(ROLE_ADS, COMP_OPTIMIZATION_ACTIVITY, '0001-01-01', 30, false, kenny);
    await runSnapshotJob(sql, nowJul);

    const snap = await getSnapshot(sql, director(), kenny, JUNE);
    expect(compByName(snap.components, COMP_OPTIMIZATION_ACTIVITY)!.raw).toBeCloseTo(50, 2);
  });

  // A per-staff placeholder target still flags the snapshot (targets_placeholder),
  // exactly as a role-default placeholder does.
  it('per-staff placeholder target flags targets_placeholder', async () => {
    const { kenny } = await kennyFixture();
    await setTargetRow(ROLE_ADS, COMP_OPTIMIZATION_ACTIVITY, '2026-06-01', 15, true, kenny);
    await runSnapshotJob(sql, nowJul);

    const snap = await getSnapshot(sql, director(), kenny, JUNE);
    expect(snap.targetsPlaceholder).toBe(true);
  });
});

describeDb('emission fire-once (Flow 6) + idempotency', () => {
  it('emits PerformancePublished once per staff; re-run is a no-op', async () => {
    const { kenny } = await kennyFixture();
    await runSnapshotJob(sql, nowJul);

    const noteCount = async (): Promise<number> =>
      Number(
        (await sql<{ n: string }[]>`
          select count(*) as n from notifications
           where recipient_employee_id = ${kenny} and event_type = 'm14.performance.published'`)[0].n,
      );
    const snapCount = async (): Promise<number> =>
      Number((await sql<{ n: string }[]>`select count(*) as n from performance_snapshots where staff_id = ${kenny}`)[0].n);

    expect(await noteCount()).toBe(1);
    expect(await snapCount()).toBe(1);

    // Re-run: idempotent for Kenny — no new snapshot, no new emission.
    await runSnapshotJob(sql, nowJul);
    expect(await noteCount()).toBe(1);
    expect(await snapCount()).toBe(1);
  });
});

describeDb('storage immutability (house rule 3 / §5.4 triggers)', () => {
  it('UPDATE and DELETE on a snapshot are blocked', async () => {
    const { kenny } = await kennyFixture();
    await runSnapshotJob(sql, nowJul);
    const id = (await sql<{ id: string }[]>`select id from performance_snapshots where staff_id = ${kenny}`)[0].id;
    await expect(sql`update performance_snapshots set final_score = 1 where id = ${id}`).rejects.toThrow();
    await expect(sql`delete from performance_snapshots where id = ${id}`).rejects.toThrow();
  });
});

describeDb('AM profile (avg CHR 50%) + redistribution', () => {
  it('missing complaint/revision components redistribute → profile = avg CHR; AM has no modifier', async () => {
    const am = uid('EMP-AMS');
    const c1 = uid('CLI-A1');
    const c2 = uid('CLI-A2');
    await insEmployee(am, 'Account', 'ZZ-AM-Jab');
    await insRoleMapping('Account', 'ZZ-AM-Jab', 'Account', 'staff');
    await insClient(c1, am);
    await insClient(c2, am);
    await insCHRSnapshot(uid('CHR'), c1, 80, '[]');
    await insCHRSnapshot(uid('CHR'), c2, 90, '[]');

    await runSnapshotJob(sql, nowJul);
    const snap = await getSnapshot(sql, director(), am, JUNE);
    const chr = compByName(snap.components, COMP_CHR_AVERAGE)!;
    expect(chr.included).toBe(true);
    expect(chr.raw).toBeCloseTo(85, 2); // (80+90)/2
    expect(chr.effectiveWeight).toBeCloseTo(100, 2); // redistributed to 100
    expect(snap.profileScore).toBeCloseTo(85, 2);
    expect(snap.modifier.present).toBe(false); // AM: no Client-Outcome Modifier (Rule 3)
    expect(snap.finalScore).toBeCloseTo(85, 2);
  });
});

describeDb('D-14: AM Weekly-Recap Discipline (M14 §9 / M6D RM-9)', () => {
  it('counts on-time AM-closed recaps; force-closed & Head-reopened count against (permanent flag)', async () => {
    const am = uid('EMP-AMD');
    const client = uid('CLI-AMD');
    await insEmployee(am, 'Account', 'ZZ-AM-Jab');
    await insRoleMapping('Account', 'ZZ-AM-Jab', 'Account', 'staff');
    await insClient(client, am);
    // Four June weeks, one recap each:
    await insRecap(uid('WRR'), client, '2026-06-01', 23, 'Ditutup', false);          // AM-closed on time → numerator
    await insRecap(uid('WRR'), client, '2026-06-08', 24, 'Ditutup Otomatis', true);   // force-closed → against
    await insRecap(uid('WRR'), client, '2026-06-15', 25, 'Ditutup', true);            // force-closed then Head-reopened & AM-closed → still against (permanent flag)
    await insRecap(uid('WRR'), client, '2026-06-22', 26, 'Terbuka', false);           // never closed → against

    await runSnapshotJob(sql, nowJul);
    const snap = await getSnapshot(sql, director(), am, JUNE);
    const rd = compByName(snap.components, COMP_RECAP_DISCIPLINE)!;
    expect(rd.included).toBe(true);
    expect(rd.raw).toBeCloseTo(25, 6); // 1 of 4 recaps properly closed → 25%
  });

  it('excludes + redistributes when the AM has no recap in the period (Rule 6)', async () => {
    const am = uid('EMP-AMN');
    const client = uid('CLI-AMN');
    await insEmployee(am, 'Account', 'ZZ-AM-Jab');
    await insRoleMapping('Account', 'ZZ-AM-Jab', 'Account', 'staff');
    await insClient(client, am);
    await insCHRSnapshot(uid('CHR'), client, 88, '[]'); // only CHR present

    await runSnapshotJob(sql, nowJul);
    const snap = await getSnapshot(sql, director(), am, JUNE);
    const rd = compByName(snap.components, COMP_RECAP_DISCIPLINE)!;
    expect(rd.included).toBe(false); // no recap → excluded
    // CHR is the only survivor → redistributed to 100% → profile = 88.
    expect(snap.profileScore).toBeCloseTo(88, 2);
  });

  it('a client whose recaps are absent (all-hold, RM-2) never enters the denominator', async () => {
    // The denominator is set by which recaps EXIST; wrr_monday_job only opens recaps
    // for active clients (excluding all-hold, RM-2). Modelled here directly: an AM
    // with one active client (1 recap, on time) and one all-hold client (NO recap)
    // scores 100 — the hold client does not dilute discipline.
    const am = uid('EMP-AMH');
    const active = uid('CLI-ACT');
    const held = uid('CLI-HLD');
    await insEmployee(am, 'Account', 'ZZ-AM-Jab');
    await insRoleMapping('Account', 'ZZ-AM-Jab', 'Account', 'staff');
    await insClient(active, am);
    await insClient(held, am);
    await insRecap(uid('WRR'), active, '2026-06-01', 23, 'Ditutup', false); // only the active client has a recap
    await runSnapshotJob(sql, nowJul);
    const snap = await getSnapshot(sql, director(), am, JUNE);
    const rd = compByName(snap.components, COMP_RECAP_DISCIPLINE)!;
    expect(rd.included).toBe(true);
    expect(rd.raw).toBeCloseTo(100, 6); // 1/1 — the held client contributes no recap
  });
});

describeDb('D-14: Division Weekly-Note Compliance (M14 §9 / M6D RM-8)', () => {
  it('scores % of division-touched recaps that filed the mandatory weekly note', async () => {
    const cre = uid('EMP-CREN');
    const client = uid('CLI-CREN');
    await insEmployee(cre, 'Creative', 'ZZ-Cre-Jab');
    await insRoleMapping('Creative', 'ZZ-Cre-Jab', 'Creative', 'staff');
    await insEmployee('ZZ-AM-CREN', 'Account', 'ZZ-AM-Jab');
    await insClient(client, 'ZZ-AM-CREN');
    // Two June recaps Creative touched; a note filed for only one → 50%.
    const r1 = uid('WRR');
    const r2 = uid('WRR');
    await insRecap(r1, client, '2026-06-01', 23, 'Ditutup', false);
    await insRecap(r2, client, '2026-06-08', 24, 'Ditutup', false);
    await insWrrDivisi(r1, 'Creative');
    await insWrrDivisi(r2, 'Creative');
    await insCatatanDivisi(r1, 'Creative'); // only r1 has the note

    await runSnapshotJob(sql, nowJul);
    const snap = await getSnapshot(sql, director(), cre, JUNE);
    const nc = compByName(snap.components, COMP_NOTE_COMPLIANCE)!;
    expect(nc.included).toBe(true);
    expect(nc.raw).toBeCloseTo(50, 6); // 1 of 2 touched recaps got a note
    expect(nc.baseWeight).toBeCloseTo(5, 6); // the carved 5% division slice
  });

  it('excludes + redistributes when the division touched no recap that period (Rule 6)', async () => {
    const cre = uid('EMP-CREZ');
    await insEmployee(cre, 'Creative', 'ZZ-Cre-Jab');
    await insRoleMapping('Creative', 'ZZ-Cre-Jab', 'Creative', 'staff');
    await runSnapshotJob(sql, nowJul);
    const snap = await getSnapshot(sql, director(), cre, JUNE);
    const nc = compByName(snap.components, COMP_NOTE_COMPLIANCE)!;
    expect(nc.included).toBe(false); // no division-touched recap → excluded
  });
});

describeDb('X-12: AM Plan-Periode Discipline (M16 §6.4)', () => {
  it('counts periods the AM closed themselves against those force-closed by B-09', async () => {
    const am = uid('EMP-PDD');
    const client = uid('CLI-PDD');
    await insEmployee(am, 'Account', 'ZZ-AM-Jab');
    await insRoleMapping('Account', 'ZZ-AM-Jab', 'Account', 'staff');
    await insClient(client, am);
    // Four June periods due, one each:
    await insPlanPeriode(uid('PLN'), client, 1, '2026-06-07', 'Ditutup');           // AM-closed on time → numerator
    await insPlanPeriode(uid('PLN'), client, 2, '2026-06-14', 'Ditutup Otomatis'); // force-closed by B-09 → against
    await insPlanPeriode(uid('PLN'), client, 3, '2026-06-21', 'Ditutup');           // AM-closed on time → numerator
    await insPlanPeriode(uid('PLN'), client, 4, '2026-06-28', 'Aktif');            // still open, not yet terminal → not counted either way

    await runSnapshotJob(sql, nowJul);
    const snap = await getSnapshot(sql, director(), am, JUNE);
    const pd = compByName(snap.components, COMP_PLAN_PERIODE_DISCIPLINE)!;
    expect(pd.included).toBe(true);
    // 2 of 3 terminal periods closed by the AM (the still-Aktif one isn't terminal, so it's outside the denominator) → 66.67%.
    expect(pd.raw).toBeCloseTo((2 / 3) * 100, 6);
  });

  it('excludes + redistributes when the AM has no Plan periode due in the period (Rule 6)', async () => {
    const am = uid('EMP-PDN');
    const client = uid('CLI-PDN');
    await insEmployee(am, 'Account', 'ZZ-AM-Jab');
    await insRoleMapping('Account', 'ZZ-AM-Jab', 'Account', 'staff');
    await insClient(client, am);
    await insCHRSnapshot(uid('CHR'), client, 90, '[]'); // only CHR present

    await runSnapshotJob(sql, nowJul);
    const snap = await getSnapshot(sql, director(), am, JUNE);
    const pd = compByName(snap.components, COMP_PLAN_PERIODE_DISCIPLINE)!;
    expect(pd.included).toBe(false); // no Plan periode due → excluded
  });
});

describeDb('placeholder target flagged', () => {
  it('a KOL creator_count using the seeded placeholder target flags targets_placeholder', async () => {
    const koko = uid('EMP-KOL');
    const client = uid('CLI-KOL');
    const svc = uid('SVC-KOL');
    const brief = uid('BRF-KOL');
    const bkg = uid('BKG-KOL');
    await insEmployee(koko, 'KOL', 'ZZ-KOL-Jab');
    await insRoleMapping('KOL', 'ZZ-KOL-Jab', 'KOL', 'staff');
    await insEmployee('ZZ-AM-KOL', 'Account', 'ZZ-AM-Jab');
    await insClient(client, 'ZZ-AM-KOL');
    await insService(svc, client);
    await sql`insert into briefs (id, service_id, title, status, assigned_division, created_by)
      values (${brief}, ${svc}, 'B', '[In Progress]', 'KOL', 'ZZ-TEST')`;
    await sql`insert into creator_bookings (id, brief_id, creator_name, platform, source_pool, agreed_rate, status, sla_target_hours, assigned_coordinator, created_at, created_by)
      values (${bkg}, ${brief}, 'C', 'TikTok', 'MCN MEA Roster', '1000000.00', '[QC Passed]', 100, ${koko}, '2026-06-01T00:00:00Z', 'ZZ-TEST')`;
    await insAudit('creator_booking', bkg, 'transition:[QC Review]->[QC Passed]', new Date('2026-06-05T00:00:00Z'));

    await runSnapshotJob(sql, nowJul);
    const snap = await getSnapshot(sql, director(), koko, JUNE);
    expect(snap.targetsPlaceholder).toBe(true); // creator_count used the seeded placeholder target
    const cc = compByName(snap.components, COMP_CREATOR_COUNT)!;
    expect(cc.included).toBe(true);
    expect(cc.raw).toBeCloseTo(10, 2); // 1/10 × 100
    const st = compByName(snap.components, COMP_SOURCING_TURNAROUND)!;
    expect(st.diagnostic).toBe(true);
  });
});

describeDb('visibility (Rule 7) + scan gate', () => {
  it('own/lead/OD/Director see; other staff + cross-division lead do not; scan is Director-only', async () => {
    const { kenny } = await kennyFixture();
    await runSnapshotJob(sql, nowJul);

    // Kenny sees his own.
    await expect(getSnapshot(sql, adsStaff(kenny), kenny, JUNE)).resolves.toBeDefined();
    // A different Ads staffer cannot see Kenny's (own-only).
    await expect(getSnapshot(sql, adsStaff('ZZ-OTHER'), kenny, JUNE)).rejects.toBeInstanceOf(NotFoundError);
    // Ads lead (division-wide), OD, Director all see it.
    for (const a of [adsLead(), odActor(), director()]) {
      await expect(getSnapshot(sql, a, kenny, JUNE)).resolves.toBeDefined();
    }
    // A Creative lead may NOT see an Ads staffer (cross-division).
    const creativeLead: Actor = { employeeId: 'ZZ-CL', divisi: 'Creative', role: permission.makeRole({ division: 'Creative', level: 'lead' }) };
    await expect(getSnapshot(sql, creativeLead, kenny, JUNE)).rejects.toBeInstanceOf(NotFoundError);

    // Scan gate: Director only.
    await expect(runScan(sql, director(), nowJul)).resolves.toBeDefined();
    await expect(runScan(sql, adsLead(), nowJul)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(runScan(sql, odActor(), nowJul)).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describeDb('team rollup (Rule 5 simple average, derived on read)', () => {
  it('averages members\' finals; a cross-division lead is denied', async () => {
    const k1 = uid('EMP-K1');
    const k2 = uid('EMP-K2');
    await insEmployee(k1, 'Ads', 'ZZ-Ads-Spec');
    await insEmployee(k2, 'Ads', 'ZZ-Ads-Spec');
    await insRoleMapping('Ads', 'ZZ-Ads-Spec', 'Ads', 'staff');
    // Direct snapshot inserts (final 90 and 70 → avg 80).
    for (const [id, staff, final] of [['PERF-202606-9001', k1, 90], ['PERF-202606-9002', k2, 70]] as const) {
      await sql`insert into performance_snapshots (id, staff_id, role_type, period_start, period_end, profile_score, modifier_value, final_score, components_json, computed_by)
        values (${id}, ${staff}, 'Ads', '2026-06-01', '2026-06-30', ${final}, 0, ${final}, '{"components":[]}'::jsonb, 'system')`;
    }
    const roll = await teamRollup(sql, director(), 'Ads', JUNE);
    // Other parallel-test Ads staff may also carry June snapshots; assert OUR two are present and the average includes them.
    const mine = roll.members.filter((m) => m.staffId === k1 || m.staffId === k2);
    expect(mine).toHaveLength(2);
    expect(roll.teamAverage).not.toBeNull();

    const creativeLead: Actor = { employeeId: 'ZZ-CL', divisi: 'Creative', role: permission.makeRole({ division: 'Creative', level: 'lead' }) };
    await expect(teamRollup(sql, creativeLead, 'Ads', JUNE)).rejects.toBeInstanceOf(ForbiddenError);
  });

  // Feedback OD 2026-10-22: Ringkasan Tim butuh NAMA karyawan, bukan ID saja.
  it('members carry staffNama (employee_display_name), falling back to the id when the name is unresolvable', async () => {
    const known = uid('EMP-NM');
    const tanpaNama = uid('EMP-NONAME'); // nama kosong di HRIS
    await sql`insert into employees (employee_id, nama, email, divisi, jabatan, status_aktif, created_by)
      values (${known}, 'Rina Kreatif', ${known + '@mea.id'}, 'Ads', 'ZZ-Ads-Spec', true, 'ZZ-TEST'),
             (${tanpaNama}, ${tanpaNama}, ${tanpaNama + '@mea.id'}, 'Ads', 'ZZ-Ads-Spec', true, 'ZZ-TEST')`;
    await sql`insert into performance_snapshots (id, staff_id, role_type, period_start, period_end, profile_score, modifier_value, final_score, components_json, computed_by)
      values (${'PERF-202606-NM01'}, ${known}, 'Ads', '2026-06-01', '2026-06-30', 75, 0, 75, '{"components":[]}'::jsonb, 'system'),
             (${'PERF-202606-NM02'}, ${tanpaNama}, 'Ads', '2026-06-01', '2026-06-30', 65, 0, 65, '{"components":[]}'::jsonb, 'system')`;
    const roll = await teamRollup(sql, director(), 'Ads', JUNE);
    expect(roll.members.find((m) => m.staffId === known)?.staffNama).toBe('Rina Kreatif');
    expect(roll.members.find((m) => m.staffId === tanpaNama)?.staffNama).toBe(tanpaNama);
    // fk_perf_staff menjamin staf ber-snapshot selalu punya baris employees; fallback
    // resolver (karyawan tak ditemukan ⇒ id sendiri) tetap kontrak yang dipakai di sini.
    const ghost = uid('EMP-GHOST');
    expect((await sql<{ n: string }[]>`select private.employee_display_name(${ghost}) as n`)[0].n).toBe(ghost);
    // Header /performance/[id] — snapshot tunggal membawa nama yang sama.
    expect((await getSnapshot(sql, director(), known, JUNE)).staffNama).toBe('Rina Kreatif');
  });

  // X-12 Opsi B (pemilik, 2026-09-08): hitungan insiden "realisasi belum
  // lengkap" per AM di rollup Account, informasional — TIDAK memengaruhi
  // finalScore (batas eksplisit M6ABC_BACKLOG.md X-12).
  it('X-12: Account rollup carries realisasiBelumLengkapCount per AM, unaffected finalScore; null for non-AM divisions', async () => {
    const am = uid('EMP-RBL');
    const client = uid('CLI-RBL');
    const plan = uid('PLAN-RBL');
    await insEmployee(am, 'Account', 'ZZ-AM-Jab');
    await insRoleMapping('Account', 'ZZ-AM-Jab', 'Account', 'staff');
    await insClient(client, am);
    await sql`
      insert into plan (id, client_id, contract_id, lingkup, status, periode_no,
                        tanggal_mulai, tanggal_akhir, jumlah_minggu, created_by)
      values (${plan}, ${client}, null, 'klien', 'Ditutup', 1, '2026-06-01', '2026-06-30', 4, 'ZZ-TEST')`;
    // Dua insiden di Juni — B-09 (`sweepRealisasiBelumLengkap`) menjaga satu per
    // periode via audit_log lookup, tapi tes ini hanya membuktikan HITUNGANNYA,
    // bukan meniru idempotency job itu sendiri.
    await insAudit('plan', plan, 'realisasi_belum_lengkap', new Date('2026-06-20T00:00:00Z'));
    await insAudit('plan', plan, 'realisasi_belum_lengkap', new Date('2026-06-25T00:00:00Z'));

    const am2 = uid('EMP-RBL2'); // AM lain di Juni yang sama, nol insiden — hitungan tidak bocor antar-AM.
    await insEmployee(am2, 'Account', 'ZZ-AM-Jab');
    await sql`insert into performance_snapshots (id, staff_id, role_type, period_start, period_end, profile_score, modifier_value, final_score, components_json, computed_by)
      values (${'PERF-202606-RBL1'}, ${am}, 'AM', '2026-06-01', '2026-06-30', 80, 0, 80, '{"components":[]}'::jsonb, 'system'),
             (${'PERF-202606-RBL2'}, ${am2}, 'AM', '2026-06-01', '2026-06-30', 90, 0, 90, '{"components":[]}'::jsonb, 'system')`;

    const roll = await teamRollup(sql, director(), 'Account', JUNE);
    const mine = roll.members.find((m) => m.staffId === am);
    const other = roll.members.find((m) => m.staffId === am2);
    expect(mine).toBeDefined();
    expect(mine!.realisasiBelumLengkapCount).toBe(2);
    expect(mine!.finalScore).toBe(80); // unaffected — X-12 belum diberi bobot skor
    expect(other).toBeDefined();
    expect(other!.realisasiBelumLengkapCount).toBe(0); // nol insiden, bukan undefined/null (Map lookup miss ⇒ nol via ?? tidak salah dibaca "tidak berlaku")

    // Divisi non-Account (mis. Ads): metrik ini AM-only (Plan AM-owned) — selalu null.
    const adsRoll = await teamRollup(sql, director(), 'Ads', JUNE);
    for (const m of adsRoll.members) {
      expect(m.realisasiBelumLengkapCount).toBeNull();
    }
  });
});

describeDb('config: Σ≠100 rejected; gate Director-only', () => {
  it('validates weight sum and role type, gates on Director, audits the change', async () => {
    const bad = { speed_score: 30, roas_attainment: 30, gmv_impact: 25, optimization_activity: 20 }; // 105
    await expect(setWeights(sql, director(), ROLE_ADS, bad)).rejects.toBeInstanceOf(ValidationError);
    const good = { speed_score: 25, roas_attainment: 30, gmv_impact: 25, optimization_activity: 20 };
    await expect(setWeights(sql, director(), ROLE_ADS, good)).resolves.toBeUndefined();
    await expect(setWeights(sql, adsLead(), ROLE_ADS, good)).rejects.toBeInstanceOf(ForbiddenError);
    // 'Sales' sendiri kini VALID (KS-4b, di bawah) — pakai role_type yang
    // benar-benar tidak terdaftar untuk menjaga assersi ini.
    await expect(setWeights(sql, director(), 'Bogus', good)).rejects.toBeInstanceOf(ValidationError);
    const n = Number(
      (await sql<{ n: string }[]>`select count(*) as n from audit_log where entity_type = 'perf_kpi_weights' and action = 'weights_set'`)[0].n,
    );
    expect(n).toBeGreaterThanOrEqual(1);
    // Setting via setTarget path is also Director-gated + audited.
    await expect(setTarget(sql, adsLead(), { roleType: ROLE_ADS, component: COMP_GMV_IMPACT, periodStart: '', targetValue: 1, isPlaceholder: false }))
      .rejects.toBeInstanceOf(ForbiddenError);
    await expect(setTarget(sql, director(), { roleType: ROLE_ADS, component: COMP_GMV_IMPACT, periodStart: '2026-06-01', targetValue: 999, isPlaceholder: false }))
      .resolves.toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// LT-33 — AI Optimizer / Store Operation: brand-new role types, weight 0.
// ---------------------------------------------------------------------------
describeDb('LT-33: AI Optimizer / Store Operation role types (registered at weight 0)', () => {
  /** A Brief-as-task in `division`, [Approved] within SLA in June (mirrors insAdsBrief, parametrized). */
  async function insDivisionBrief(id: string, svcId: string, pic: string, division: string, sla: number, turnaroundH: number): Promise<void> {
    await sql`insert into briefs (id, service_id, title, status, assigned_division, assigned_pic, sla_target_hours, created_by)
      values (${id}, ${svcId}, 'B', '[Approved]', ${division}, ${pic}, ${sla}, 'ZZ-TEST')`;
    const start = new Date('2026-06-10T00:00:00Z');
    await insAudit('brief', id, 'transition:[To Do]->[In Progress]', start);
    await insAudit('brief', id, 'transition:[In Review]->[Approved]', new Date(start.getTime() + turnaroundH * 3_600_000));
  }

  it.each(['AI Optimizer', 'Store Operation'])('%s: the role type is wired end to end, but renders "—" — every component registered at weight 0', async (division) => {
    const staff = uid('EMP-NEWDIV');
    const client = uid('CLI-NEWDIV');
    const svc = uid('SVC-NEWDIV');
    const brief = uid('BRF-NEWDIV');
    await insEmployee(staff, division, 'ZZ-NEWDIV-Jab');
    await insRoleMapping(division, 'ZZ-NEWDIV-Jab', division, 'staff');
    await insEmployee('ZZ-AM-NEWDIV', 'Account', 'ZZ-AM-Jab');
    await insClient(client, 'ZZ-AM-NEWDIV');
    await insService(svc, client);
    await insDivisionBrief(brief, svc, staff, division, 10, 5); // 5h/10h SLA → Speed transform 100

    await runSnapshotJob(sql, nowJul);
    const snap = await getSnapshot(sql, director(), staff, JUNE);
    expect(snap.roleType).toBe(division); // roleTypeOfDivision resolved correctly, gatherProfile did not crash
    const speed = compByName(snap.components, COMP_SPEED_SCORE)!;
    expect(speed.baseWeight).toBe(0); // migration 20260830040000
    expect(speed.effectiveWeight).toBe(0);
    // scoreProfile's all-zero-availableBase shape (same as the existing
    // "all-excluded → profileOk false" test above): every component reports
    // included=false / raw=null at the OUTPUT layer once availableBase is 0,
    // even though gatherProfile genuinely computed a real candidate upstream
    // (this Brief WAS approved within SLA) — the raw value simply never
    // reaches components_json when nothing has weight to show it with.
    expect(speed.included).toBe(false);
    expect(speed.raw).toBeNull();
    expect(snap.profileScore).toBeNull();
    expect(snap.scoreDisplay).toBe('—');
    expect(snap.finalScore).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// KS-4b — `Sales` registered at the CONFIG layer only (DECISIONS.md 2026-09-05).
// Deliberately NOT the LT-33 pattern above: Sales has no candidate provider and
// is not a division_registry entry, so it must NOT reach runSnapshotJob yet —
// that would mint a PERMANENT null-score snapshot + a hollow notification for
// every real Sales employee, for a role type with zero components decided.
// ---------------------------------------------------------------------------
describeDb('Sales di KPI M14 (keputusan 2026-11-06 sales-kpi-m14-bobot-default)', () => {
  const salesLead = (id: string): Actor => ({ employeeId: id, divisi: 'Sales', role: permission.makeRole({ division: 'Sales', level: 'lead' }) });
  const salesStaff = (id: string): Actor => ({ employeeId: id, divisi: 'Sales', role: permission.makeRole({ division: 'Sales', level: 'staff' }) });
  const clearSalesWeights = async () => { await sql`delete from perf_kpi_weights where role_type = ${ROLE_SALES}`; };

  it('tanpa baris DB, bobot Sales = default SAMA RATA (25 × 4) dan ditandai DEFAULT di listWeights', async () => {
    await clearSalesWeights();
    const sales = (await listWeights(sql, director())).filter((w) => w.roleType === ROLE_SALES);
    expect(sales.map((w) => w.component).sort()).toEqual(Object.keys(SALES_DEFAULT_WEIGHTS).sort());
    expect(sales.every((w) => w.weight === 25 && w.updatedBy === DEFAULT_WEIGHTS_MARKER)).toBe(true);
    expect(Object.values(SALES_DEFAULT_WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
  });

  it('COO (lapisan OD) dan Director boleh mengubah bobot Sales; OD tetap tidak boleh role lain; Sales sendiri tidak boleh; key asing ditolak', async () => {
    await clearSalesWeights();
    try {
      const w = { [COMP_SALES_OMZET]: 40, [COMP_SALES_CLOSING_RATIO]: 30, [COMP_SALES_KLIEN_MIN_KONTRAK]: 20, [COMP_SALES_SCOUTING_CLOSING]: 10 };
      expect(canManageWeights(odActor(), ROLE_SALES)).toBe(true);
      expect(canManageWeights(odActor(), ROLE_ADS)).toBe(false);
      await expect(setWeights(sql, odActor(), ROLE_SALES, w)).resolves.toBeUndefined();
      const rows = await sql<{ component: string; weight: string; updated_by: string }[]>`
        select component, weight, updated_by from perf_kpi_weights where role_type = ${ROLE_SALES} order by component`;
      expect(rows.find((r) => r.component === COMP_SALES_OMZET)?.weight).toBe('40.000');
      expect(rows.every((r) => r.updated_by === 'ZZ-OD')).toBe(true);
      // Baris DB menggantikan default sepenuhnya.
      const listed = (await listWeights(sql, director())).filter((x) => x.roleType === ROLE_SALES);
      expect(listed.some((x) => x.updatedBy === DEFAULT_WEIGHTS_MARKER)).toBe(false);

      await expect(setWeights(sql, director(), ROLE_SALES, w)).resolves.toBeUndefined();
      await expect(setWeights(sql, odActor(), ROLE_ADS, { [COMP_SPEED_SCORE]: 100 })).rejects.toBeInstanceOf(ForbiddenError);
      await expect(setWeights(sql, salesLead('ZZ-SLEAD'), ROLE_SALES, w)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(setWeights(sql, director(), ROLE_SALES, { closing_ratio: 100 })).rejects.toBeInstanceOf(ValidationError);
      await expect(setWeights(sql, director(), ROLE_SALES, { [COMP_SALES_OMZET]: 90 })).rejects.toBeInstanceOf(ValidationError);
    } finally {
      await clearSalesWeights();
    }
  });

  it('job bulanan kini menskor staff Sales: tanpa target OKR semua komponen dikecualikan → skor "—" (null), bukan 0; rollup Sales terbuka untuk Head Sales', async () => {
    await clearSalesWeights();
    const staff = uid('EMP-SALESM14');
    await insEmployee(staff, 'Sales', 'ZZ-SALESM14-Jab');
    await insRoleMapping('Sales', 'ZZ-SALESM14-Jab', 'Sales', 'staff');

    await runSnapshotJob(sql, nowJul);
    const snap = await getSnapshot(sql, director(), staff, JUNE);
    expect(snap.roleType).toBe(ROLE_SALES);
    expect(snap.finalScore).toBeNull();
    expect(snap.scoreDisplay).toBe('—');
    expect(snap.components.map((c) => c.name).sort()).toEqual(Object.keys(SALES_DEFAULT_WEIGHTS).sort());
    expect(snap.components.every((c) => !c.included && c.excludedReason !== '')).toBe(true);

    // Visibilitas (Rule 7): Head Sales melihat timnya, lead divisi lain tidak, staff Sales lain tidak.
    const roll = await teamRollup(sql, salesLead('ZZ-SLEAD'), 'Sales', JUNE);
    expect(roll.members.some((m) => m.staffId === staff)).toBe(true);
    await expect(teamRollup(sql, adsLead(), 'Sales', JUNE)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(getSnapshot(sql, salesStaff('ZZ-SALES-LAIN'), staff, JUNE)).rejects.toBeInstanceOf(NotFoundError);
    await expect(getSnapshot(sql, salesStaff(staff), staff, JUNE)).resolves.toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// LT-32 — kecepatan_review_am wiring: a real AM portfolio produces the component.
// ---------------------------------------------------------------------------
describeDb('LT-32: kecepatan_review_am wiring (AM)', () => {
  it('is computed from the real AM portfolio waktuAmBelumBukaHours, weighted 10% against the 24h target (LT-1)', async () => {
    const am = uid('EMP-AMK');
    const client = uid('CLI-AMK');
    const svc = uid('SVC-AMK');
    const brief = uid('BRF-AMK');
    await insEmployee(am, 'Account', 'ZZ-AM-Jab');
    await insRoleMapping('Account', 'ZZ-AM-Jab', 'Account', 'staff');
    await insClient(client, am);
    await insService(svc, client);
    // Ads brief: PIC submits promptly, AM opens 48h later — pure AM latency.
    await sql`insert into briefs (id, service_id, title, status, assigned_division, assigned_pic, sla_target_hours, created_by)
      values (${brief}, ${svc}, 'B', '[Approved]', 'Ads', 'ZZ-PIC-AMK', 24, 'ZZ-TEST')`;
    await insAudit('brief', brief, 'transition:[To Do]->[In Progress]', new Date('2026-06-01T02:00:00Z'));
    await insAudit('brief', brief, 'transition:[In Progress]->[Submitted]', new Date('2026-06-02T02:00:00Z'));
    await insAudit('brief', brief, 'transition:[Submitted]->[In Review]', new Date('2026-06-04T02:00:00Z')); // 48h wait
    await insAudit('brief', brief, 'transition:[In Review]->[Approved]', new Date('2026-06-04T04:00:00Z'));

    await runSnapshotJob(sql, nowJul);
    const snap = await getSnapshot(sql, director(), am, JUNE);
    const kra = compByName(snap.components, 'kecepatan_review_am');
    expect(kra).toBeDefined();
    // LT-1 (pemilik/COO 2026-08-29, migrasi 20260901010000): weight carved from
    // 0 to a real 10%, and the 24h target seeded in the same migration —
    // without that target row the component would still be silently excluded
    // and the whole decision would be a no-op. X-12 (migrasi 20261212010000)
    // later carved `plan_periode_discipline` out of the WHOLE post-LT-1 profile
    // (×0.90), so this component's live weight became 9, and M22 Fase 5
    // (migrasi 20261231020000, `brand_deck_discipline` 10%) carved ×0.90
    // again → 8.1 — the number itself moved, LT-1's decision (a real,
    // non-zero weight) did not.
    expect(kra!.baseWeight).toBe(8.1);
    expect(kra!.included).toBe(true);
    // 48h actual against a 24h target = 200% ⇒ OA-1 transform 200−200 = 0.
    // This is exactly the PRD §6.1 scenario the module was built for: the AM
    // who opens the brief two days late now carries that themselves.
    expect(kra!.raw).toBe(0);
    // LT-1 sisa (pemilik, 2026-09-08: "buat 1 hari kerja", migrasi
    // 20260925060000): target dikonfirmasi bukan placeholder lagi — angkanya
    // (24) tidak berubah, "1 hari kerja" MENGONFIRMASI angka yang sudah ada
    // (seed asalnya sendiri sudah menyamakan keduanya, lihat komentar migrasi
    // itu), bukan menghitung ulang. Snapshot ini tidak punya komponen
    // placeholder lain yang included (chr_average/revision_escalation_rate
    // tidak butuh target; recap_discipline & complaint_resolution_speed tidak
    // included tanpa data recap/komplain), jadi targetsPlaceholder sekarang
    // false secara menyeluruh.
    expect(snap.targetsPlaceholder).toBe(false);
    // Revision Escalation Rate now also has a real portfolio Task to fold —
    // proof `amPortfolioApprovedInPeriod` (shared with kecepatan_review_am) did
    // not break the existing component's own math.
    const rev = compByName(snap.components, 'revision_escalation_rate')!;
    expect(rev.included).toBe(true);
    expect(rev.raw).toBe(100); // one approved Task, zero revision-flagged
  });
});

// ---------------------------------------------------------------------------
// LT-9 — AM portfolio extended to AI Optimizer / Store Operation Briefs.
// ---------------------------------------------------------------------------
describeDb('LT-9: AM portfolio includes AI Optimizer / Store Operation Briefs', () => {
  it.each(['AI Optimizer', 'Store Operation'])(
    "%s Briefs now fold into the owning AM's portfolio (revision_escalation_rate + kecepatan_review_am)",
    async (division) => {
      const am = uid('EMP-AMLT9');
      const client = uid('CLI-AMLT9');
      const svc = uid('SVC-AMLT9');
      const brief = uid('BRF-AMLT9');
      await insEmployee(am, 'Account', 'ZZ-AM-Jab');
      await insRoleMapping('Account', 'ZZ-AM-Jab', 'Account', 'staff');
      await insClient(client, am);
      await insService(svc, client);
      // A SINGLE Brief in this division, no Ads Brief at all — before LT-9,
      // `amPortfolioApprovedInPeriod` only looked at 'Ads', so this portfolio
      // would have been empty and both components excluded. It is the only
      // Task in the AM's portfolio, so its inclusion IS the regression test.
      await sql`insert into briefs (id, service_id, title, status, assigned_division, assigned_pic, sla_target_hours, created_by)
        values (${brief}, ${svc}, 'B', '[Approved]', ${division}, 'ZZ-PIC-AMLT9', 24, 'ZZ-TEST')`;
      await insAudit('brief', brief, 'transition:[To Do]->[In Progress]', new Date('2026-06-01T02:00:00Z'));
      await insAudit('brief', brief, 'transition:[In Progress]->[Submitted]', new Date('2026-06-02T02:00:00Z'));
      await insAudit('brief', brief, 'transition:[Submitted]->[In Review]', new Date('2026-06-04T02:00:00Z')); // 48h wait
      await insAudit('brief', brief, 'transition:[In Review]->[Approved]', new Date('2026-06-04T04:00:00Z'));

      await runSnapshotJob(sql, nowJul);
      const snap = await getSnapshot(sql, director(), am, JUNE);
      const kra = compByName(snap.components, 'kecepatan_review_am')!;
      expect(kra.included).toBe(true);
      expect(kra.raw).toBe(0); // same 48h/24h -> 200% -> OA-1 floor 0
      const rev = compByName(snap.components, 'revision_escalation_rate')!;
      expect(rev.included).toBe(true);
      expect(rev.raw).toBe(100); // one approved Task, zero revision-flagged
    },
  );

  it('does NOT extend to KOL or Live Stream — neither runs a Brief through brief_task', async () => {
    const am = uid('EMP-AMLT9X');
    const client = uid('CLI-AMLT9X');
    const svc = uid('SVC-AMLT9X');
    const brief = uid('BRF-AMLT9X');
    await insEmployee(am, 'Account', 'ZZ-AM-Jab');
    await insRoleMapping('Account', 'ZZ-AM-Jab', 'Account', 'staff');
    await insClient(client, am);
    await insService(svc, client);
    await sql`insert into briefs (id, service_id, title, status, assigned_division, assigned_pic, sla_target_hours, created_by)
      values (${brief}, ${svc}, 'B', '[Approved]', 'KOL', 'ZZ-PIC-AMLT9X', 24, 'ZZ-TEST')`;
    await insAudit('brief', brief, 'transition:[To Do]->[In Progress]', new Date('2026-06-01T02:00:00Z'));
    await insAudit('brief', brief, 'transition:[In Progress]->[Submitted]', new Date('2026-06-02T02:00:00Z'));
    await insAudit('brief', brief, 'transition:[Submitted]->[In Review]', new Date('2026-06-04T02:00:00Z'));
    await insAudit('brief', brief, 'transition:[In Review]->[Approved]', new Date('2026-06-04T04:00:00Z'));

    await runSnapshotJob(sql, nowJul);
    const snap = await getSnapshot(sql, director(), am, JUNE);
    const kra = compByName(snap.components, 'kecepatan_review_am')!;
    expect(kra.included).toBe(false); // portfolio still empty — KOL never joined it
    const rev = compByName(snap.components, 'revision_escalation_rate')!;
    expect(rev.included).toBe(false);
  });
});
