import { describe, expect, it, vi } from 'vitest';
import {
  CATALOG,
  CATALOG_VERSION,
  CATALOG_VERSIONS,
  EVENTS,
  type NotifyEmitArgs,
  type NotifyExecutor,
  emit,
  events,
  eventsOfVersion,
  isEventType,
  registeredEventCount,
} from './notification';

describe('frozen catalog', () => {
  // O55 (DECISIONS 2026-08-07): the catalog is still frozen, but "frozen" is now
  // enforced against the REGISTRY rather than a literal. The literal used to be
  // 15, then 17, and each bump meant touching the invariant itself — an
  // invariant that is routinely edited has stopped being one. What follows never
  // hard-codes a total: it asserts the catalog matches what is registered, and
  // asserts separately that each version's membership is exactly what was
  // signed off. Adding an event without registering it fails the first test;
  // adding it to the wrong version fails the second or third.
  it('has exactly as many events as the registry accounts for', () => {
    expect(events()).toHaveLength(registeredEventCount());
    // Every event belongs to a registered version — no orphans.
    for (const e of events()) {
      expect(CATALOG_VERSIONS.map((v) => v.version)).toContain(CATALOG[e].version);
    }
    // Every registered version's declared count matches its actual membership.
    for (const v of CATALOG_VERSIONS) {
      expect(eventsOfVersion(v.version)).toHaveLength(v.eventCount);
    }
  });

  it('is at version 36, and the versions are registered in order with no gaps', () => {
    expect(CATALOG_VERSION).toBe(36);
    expect(CATALOG_VERSIONS.map((v) => v.version)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36]);
    // A registry row with no decision reference is how an un-signed-off
    // amendment would sneak in looking legitimate.
    for (const v of CATALOG_VERSIONS) {
      expect(v.decisionRef).toMatch(/DECISIONS/);
    }
  });

  /**
   * v15 (Feedback OD 2026-09-07) is registered here, in F, while its emitters
   * are built by two parallel paths afterwards — so for a while these four
   * events exist with nothing firing them. That is safe by design (the gate
   * compares event NAMES, not callers), but it also means nothing else in the
   * tree references them yet: the usual protection of a compile error does not
   * apply, and a name or resolver could be changed without anything noticing.
   *
   * Asserted by literal string, not via EVENTS.*, for exactly that reason —
   * `EVENTS.BriefSelesai` would follow a rename silently, and the emitters
   * being written elsewhere name these events by their wire value.
   */
  it('registers the four v15 events by name and recipient', () => {
    expect(eventsOfVersion(15).sort()).toEqual([
      'm6.brief.selesai',
      'm6.brief.siap_review_am',
      'm9.booking.jatuh_tempo',
      'm9.campaign.mendekati_akhir',
    ]);
    // Recipient shape: the two Brief events go to ONE person (the owning AM),
    // the two KOL ones fan out to the KOL coordinator as well.
    expect(CATALOG['m6.brief.siap_review_am'].resolver).toBe('explicit');
    expect(CATALOG['m6.brief.selesai'].resolver).toBe('explicit');
    expect(CATALOG['m9.booking.jatuh_tempo'].resolver).toBe('explicitOrLeads');
    expect(CATALOG['m9.campaign.mendekati_akhir'].resolver).toBe('explicitOrLeads');
  });

  it('registers the two v28 events (M22 tenggat Brand Analysis) by name and recipient', () => {
    // Literal, same reason as v15: the emitter is the SQL job, not a TS caller.
    expect(eventsOfVersion(28).sort()).toEqual(['branddeck.lewat_tenggat', 'branddeck.tenggat_mendekat']);
    expect(CATALOG['branddeck.tenggat_mendekat'].resolver).toBe('explicit');
    expect(CATALOG['branddeck.lewat_tenggat'].resolver).toBe('explicitOrLeads');
  });

  it('registers the one v29 event (Payment History — refund/alih jasa menunggu verifikasi)', () => {
    // Literal: penerimanya dihitung domain (Finance aktif + Director), jadi resolvernya explicit.
    expect(eventsOfVersion(29)).toEqual(['m5.penyesuaian.menunggu_verifikasi']);
    expect(CATALOG['m5.penyesuaian.menunggu_verifikasi'].resolver).toBe('explicit');
  });
  it('registers the one v35 event (Upload PDT perlu diperbaiki)', () => {
    expect(eventsOfVersion(35)).toEqual(['pdt.upload.perlu_perbaikan']);
    expect(CATALOG['pdt.upload.perlu_perbaikan'].resolver).toBe('explicit');
  });

  it('registers the two v36 events (Pengingat Laporan PDT wajib)', () => {
    expect(eventsOfVersion(36)).toEqual(['pdt.laporan.wajib_pengingat', 'pdt.laporan.wajib_terlambat']);
    for (const e of eventsOfVersion(36)) expect(CATALOG[e].resolver).toBe('explicitOrLeads');
  });

  it('registers the one v34 event (Advertiser ditugaskan)', () => {
    // Literal: web-internal memberi label event ini lewat nilai wire-nya.
    expect(eventsOfVersion(34)).toEqual(['m8.advertiser.ditugaskan']);
    expect(CATALOG['m8.advertiser.ditugaskan'].resolver).toBe('explicit');
  });
  it('registers the four v33 events (Draft Kontrak Otomatis)', () => {
    expect(eventsOfVersion(33)).toEqual([
      'm0.kontrak.draft_dibuat', 'm0.kontrak.perlu_review', 'm0.kontrak.perlu_paraf_direksi', 'm0.kontrak.final',
    ]);
    for (const e of eventsOfVersion(33)) expect(CATALOG[e].resolver).toBe('explicit');
  });
  it('registers the three v31 events (Refund layanan)', () => {
    expect(eventsOfVersion(31)).toEqual(['m5.refund.diajukan', 'm5.refund.disetujui', 'm5.refund.ditolak']);
    for (const e of eventsOfVersion(31)) expect(CATALOG[e].resolver).toBe('explicit');
  });

  it('registers the one v32 event (PIC Task M12 ditetapkan — Meryntan 15-12)', () => {
    // Literal: web-internal memberi label event ini lewat nilai wire-nya.
    expect(eventsOfVersion(32)).toEqual(['m12.task.pic_ditugaskan']);
    expect(CATALOG['m12.task.pic_ditugaskan'].resolver).toBe('explicit');
  });


  it('registers the two v30 events (LSEB-28 — review script Account / Store Ops)', () => {
    expect(eventsOfVersion(30).sort()).toEqual(['m7.script.diteruskan_store_ops', 'm7.script.lolos_qc_store_ops']);
    expect(CATALOG['m7.script.diteruskan_store_ops'].resolver).toBe('explicit');
    expect(CATALOG['m7.script.lolos_qc_store_ops'].resolver).toBe('explicit');
  });

  it('registers the one v22 event (P7 — Laporan PDT siap terbit) by name and recipient', () => {
    // Asserted by literal, same reason as v15: the web inbox names this event by
    // its wire value, so a rename via EVENTS.* must not pass silently.
    expect(eventsOfVersion(22)).toEqual(['pdt.laporan.siap_terbit']);
    // AM pemilik comes in as `explicit`, Lead Account resolves from `division`.
    expect(CATALOG['pdt.laporan.siap_terbit'].resolver).toBe('explicitOrLeads');
  });

  it('registers the one v23 event (WEBSITE-LEAD) by name and recipient', () => {
    // Asserted by literal: the web inbox names this event by its wire value.
    expect(eventsOfVersion(23)).toEqual(['m1.lead.website_masuk']);
    // Pemilik attempt (duplikat) comes in as `explicit`, lead Sales from `division`.
    expect(CATALOG['m1.lead.website_masuk'].resolver).toBe('explicitOrLeads');
  });

  it('registers the three v24 events (M21 Tugas Grok Bot) by name and recipient', () => {
    expect(eventsOfVersion(24)).toEqual(['grok.pertanyaan', 'grok.hasil_siap', 'grok.gagal']);
    for (const e of ['grok.pertanyaan', 'grok.hasil_siap', 'grok.gagal'] as const) {
      // Pembuat + kolaborator dipasok domain grokbot.ts sebagai explicit.
      expect(CATALOG[e].resolver).toBe('explicit');
    }
  });

  it('registers the one v16 event (Bridge MSDPS→CDPS Fase 1) by name and recipient', () => {
    expect(eventsOfVersion(16)).toEqual(['bridge.order.masuk']);
    expect(CATALOG['bridge.order.masuk'].resolver).toBe('leadsOfDivision');
  });

  // The 15 frozen entries. Anything added past these is a DECISIONS.md-logged
  // deviation and must be asserted separately (below), so a silent drift back
  // into this list cannot happen unnoticed. Hoisted to describe scope because
  // the v1-membership test (O55) checks the same list from the other direction.
  const frozen = [
      'm0.negotiation.pending_approval',
      'm0.negotiation.decision',
      'm0m5.installment.due',
      'm5.contract.not_received',
      'm6.complaint.logged',
      'm9.kol.qc_failed_or_escalated',
      'm10.session.discrepancy_flagged',
      'm11.dependency.satisfied',
      'm12.block_request.submitted',
      'm12.block_request.decided',
      'm12.revision_count.flag',
      'm13.client.band_drop',
      'm14.performance.published',
      'm1.lead.co_pursuit',
    'm7.hours_logged.reminder',
  ];

  it('matches the Go EventType string values verbatim', () => {
    for (const e of frozen) {
      expect(events()).toContain(e);
    }
  });

  it('carries exactly the two logged lead-delete additions and nothing else', () => {
    // Owner decision 2026-07-29: lead delete requires Head ACC, so the Head has
    // to be notified. Pinned here so a third un-logged event fails the build.
    const added = ['m1.lead.delete_requested', 'm1.lead.delete_decided'];
    expect(EVENTS.LeadDeleteRequested).toBe('m1.lead.delete_requested');
    expect(EVENTS.LeadDeleteDecided).toBe('m1.lead.delete_decided');
    expect(CATALOG[EVENTS.LeadDeleteRequested].resolver).toBe('leadsOfDivision');
    expect(CATALOG[EVENTS.LeadDeleteDecided].resolver).toBe('explicit');
    expect(events().filter((e) => e.startsWith('m1.lead.delete'))).toEqual(added);
  });

  it('keeps v1 exactly at the 17 pre-O55 events — the amendment added nothing to it', () => {
    // This is the assertion that makes "15 event lama tak disentuh" testable.
    // The DB enforces it with a trigger; here it is enforced against the TS
    // mirror, so a v2 event mislabeled `version: 1` cannot pass review.
    expect(eventsOfVersion(1).sort()).toEqual([...frozen, ...['m1.lead.delete_requested', 'm1.lead.delete_decided']].sort());
  });

  it('carries exactly the 14 v2 events of the single M6A/6B/6C amendment (O55)', () => {
    // Names are verbatim from the PRDs (M6A §7 D12, M6B §9, M6C §10). The
    // convention break — no `mN.` prefix — is deliberate and logged; asserting
    // them here stops a later session from "tidying" them into new identifiers,
    // which would silently orphan every emit site.
    expect(eventsOfVersion(2).sort()).toEqual([
      'gate_deeskalasi_diminta',
      'gate_override_dicatat',
      'm6.client.assigned',
      'plan_baris_belum_dieksekusi',
      'plan_keberatan_kapasitas',
      'plan_periode_aktif',
      'plan_periode_ditutup',
      'plan_realisasi_belum_lengkap',
      'plan_sekarang_disarankan',
      'plan_target_diturunkan',
      'strategi_diajukan',
      'strategi_dikembalikan',
      'strategi_disetujui',
      'strategi_revisi_disarankan',
    ]);
    // O53 rode in on this amendment; assert it explicitly so closing O53 cannot
    // be claimed without the event actually existing.
    expect(EVENTS.ClientAssigned).toBe('m6.client.assigned');
    expect(CATALOG[EVENTS.ClientAssigned].version).toBe(2);
  });

  it('carries exactly the 2 v3 events of the M5-OA-7 amendment', () => {
    // Owner decision 2026-08-04: a payment-scheme change filed by SPV/Head
    // Finance only takes effect on Director ACC, so the Director must be told
    // one is waiting and the requester must be told the verdict.
    expect(eventsOfVersion(3).sort()).toEqual([
      'm5.transaction.change_decided',
      'm5.transaction.change_requested',
    ]);
    // A SEPARATE version from v2 on purpose: v2 is the M6A/6B/6C amendment, and
    // folding a Finance event into it would misdescribe what that amendment was.
    expect(CATALOG[EVENTS.TransactionChangeRequested].version).toBe(3);
    expect(CATALOG[EVENTS.TransactionChangeDecided].version).toBe(3);
    // 'explicit': Director is a LAYERED role (employee_layered_roles), not the
    // lead of a division, so `leadsOfDivision` could never resolve to them.
    expect(CATALOG[EVENTS.TransactionChangeRequested].resolver).toBe('explicit');
    expect(CATALOG[EVENTS.TransactionChangeDecided].resolver).toBe('explicit');
  });

  it('carries exactly the 1 v4 event of the A-08 D-7 amendment', () => {
    expect(eventsOfVersion(4)).toEqual(['m6a.strategi.sanggahan_target']);
    // Its own version, not an addition to v2 — same reason as v3: v2 is the
    // M6A/6B/6C §7 amendment, and §7 D12 never lists a sanggahan event. The
    // event exists because §4 marks D-7 `O (notif SPV + Head of Sales)`, i.e.
    // the PRD contradicts itself and §4 wins; the version row is where that
    // choice is visible instead of buried.
    expect(CATALOG[EVENTS.StrategiSanggahanTarget].version).toBe(4);
    // DOTTED identifier on purpose. The four v2 `strategi_*` names are plain
    // because the PRD spelled them; this one the PRD never spelled, so it takes
    // the house `mN.entitas.aksi` convention — like `m6.client.assigned`.
    expect(EVENTS.StrategiSanggahanTarget).toBe('m6a.strategi.sanggahan_target');
    // 'explicitOrLeads' because the recipients cross TWO divisions: SPV Account
    // resolves from `division`, Head of Sales has to come in as `explicit`.
    // `leadsOfDivision` can only ever resolve one of the two.
    expect(CATALOG[EVENTS.StrategiSanggahanTarget].resolver).toBe('explicitOrLeads');
  });

  it('carries exactly the 9 v5 Interview events', () => {
    // Interview / Kelola Klien tab 1. Its own version — like v3/v4 — because it
    // is a distinct amendment (DECISIONS 2026-08-11). Names verbatim from the
    // Interview spec's notification table; the plain (non-dotted) style matches
    // the v2 `strategi_*` rule: the spec wrote the identifiers.
    expect(eventsOfVersion(5).sort()).toEqual([
      'interview_butuh_data_klien',
      'interview_diajukan_dengan_kekosongan',
      'interview_dijadwalkan',
      'interview_pengingat',
      'interview_selesai',
      'interview_terlewat',
      'interview_versi_baru',
      'kualifikasi_tidak_siap',
      'kualifikasi_turun',
    ]);
    // The verdict never blocks: `kualifikasi_tidak_siap` is informational.
    expect(CATALOG[EVENTS.KualifikasiTidakSiap].version).toBe(5);
    expect(CATALOG[EVENTS.KualifikasiTidakSiap].resolver).toBe('leadsOfDivision');
  });

  it('carries exactly the 1 v6 event — prasyarat hanging escalation', () => {
    // Owner decision 2026-08-11 (bagian 2): >= 2 hanging bersyarat prerequisites
    // under one AM escalate to the AM's superiors. Its own version, like v3/v4/v5.
    expect(eventsOfVersion(6)).toEqual(['kualifikasi_prasyarat_menggantung']);
    expect(CATALOG[EVENTS.KualifikasiPrasyaratMenggantung].version).toBe(6);
    expect(CATALOG[EVENTS.KualifikasiPrasyaratMenggantung].resolver).toBe('leadsOfDivision');
  });

  it('carries exactly the 4 v7 events — M6D Rekap Hasil Mingguan', () => {
    // Owner sign-off 2026-08-13 (RM-6, "Iya ini benar."): v7 = 48. The 3 recap
    // events + catatan_divisi_belum_diisi (RM-8 mandatory division note).
    expect(eventsOfVersion(7)).toEqual([
      'rekap_mingguan_terbuka',
      'rekap_mingguan_belum_dikonfirmasi',
      'rekap_sengketa_angka',
      'catatan_divisi_belum_diisi',
    ]);
    expect(CATALOG[EVENTS.RekapMingguanTerbuka].resolver).toBe('explicit');
    expect(CATALOG[EVENTS.RekapMingguanBelumDikonfirmasi].resolver).toBe('explicitOrLeads');
    expect(CATALOG[EVENTS.RekapSengketaAngka].resolver).toBe('leadsOfDivision');
    expect(CATALOG[EVENTS.CatatanDivisiBelumDiisi].resolver).toBe('explicitOrLeads');
  });

  it('carries exactly the 4 v8 events — T-2c Hold Service two-step', () => {
    expect(eventsOfVersion(8)).toEqual([
      'service_hold_requested',
      'service_held',
      'service_hold_rejected',
      'service_resumed',
    ]);
    // Request → Head of Account (leadsOfDivision); the rest → owning AM (explicit).
    expect(CATALOG[EVENTS.ServiceHoldRequested].resolver).toBe('leadsOfDivision');
    expect(CATALOG[EVENTS.ServiceHeld].resolver).toBe('explicit');
    expect(CATALOG[EVENTS.ServiceHoldRejected].resolver).toBe('explicit');
    expect(CATALOG[EVENTS.ServiceResumed].resolver).toBe('explicit');
  });

  it('carries exactly the 2 v9 events — Penugasan Internal', () => {
    expect(eventsOfVersion(9)).toEqual([
      'penugasan_ditugaskan',
      'penugasan_selesai',
    ]);
    // Both point at ONE person each — the assignee, then the assigner — so
    // `explicit`. Neither is a division-wide announcement.
    expect(CATALOG[EVENTS.PenugasanDitugaskan].resolver).toBe('explicit');
    expect(CATALOG[EVENTS.PenugasanSelesai].resolver).toBe('explicit');
  });

  it('carries exactly the 3 v10 events — Penugasan Internal jatuh tempo + pembatalan', () => {
    expect(eventsOfVersion(10)).toEqual([
      'penugasan_mendekati_jatuh_tempo',
      'penugasan_jatuh_tempo',
      'penugasan_dibatalkan',
    ]);
    // The resolver split IS the design decision, so it is pinned here: H-1 and
    // cancellation reach the PIC alone (a reminder copied to the boss stops
    // being a reminder), while PAST DUE is the one that legitimately widens to
    // the assigner + the division lead.
    expect(CATALOG[EVENTS.PenugasanMendekatiJatuhTempo].resolver).toBe('explicit');
    expect(CATALOG[EVENTS.PenugasanJatuhTempo].resolver).toBe('explicitOrLeads');
    expect(CATALOG[EVENTS.PenugasanDibatalkan].resolver).toBe('explicit');
  });

  it('registers catalog v11 — M8 ROAS underperforming (C4), owning AM + SPV Ads', () => {
    expect(eventsOfVersion(11)).toEqual(['m8.ads.roas_underperforming']);
    expect(EVENTS.AdsRoasUnderperforming).toBe('m8.ads.roas_underperforming');
    // Owning AM (explicit) + SPV Ads (lead of the Ads division) → explicitOrLeads.
    expect(CATALOG[EVENTS.AdsRoasUnderperforming].resolver).toBe('explicitOrLeads');
    expect(CATALOG[EVENTS.AdsRoasUnderperforming].version).toBe(11);
  });

  it('every event carries a description and a valid resolver', () => {
    for (const [event, entry] of Object.entries(CATALOG)) {
      expect(event.length).toBeGreaterThan(0);
      expect(entry.description.length).toBeGreaterThan(0);
      expect(['explicit', 'leadsOfDivision', 'explicitOrLeads']).toContain(entry.resolver);
    }
  });

  it('resolver assignment matches Go NewCatalog', () => {
    expect(CATALOG[EVENTS.NegotiationPendingApproval].resolver).toBe('leadsOfDivision');
    expect(CATALOG[EVENTS.NegotiationDecision].resolver).toBe('explicit');
    expect(CATALOG[EVENTS.InstallmentDue].resolver).toBe('explicitOrLeads');
    expect(CATALOG[EVENTS.PerformancePublished].resolver).toBe('explicit');
    expect(CATALOG[EVENTS.ClientBandDrop].resolver).toBe('leadsOfDivision');
  });
});

describe('isEventType', () => {
  it('accepts cataloged events, rejects others', () => {
    expect(isEventType('m6.complaint.logged')).toBe(true);
    expect(isEventType('m0.unknown')).toBe(false);
    expect(isEventType('')).toBe(false);
  });
});

describe('emit wrapper', () => {
  function fakeExec(notified: string[]): { exec: NotifyExecutor; calls: NotifyEmitArgs[] } {
    const calls: NotifyEmitArgs[] = [];
    return {
      calls,
      exec: {
        notifyEmit: vi.fn(async (args: NotifyEmitArgs) => {
          calls.push(args);
          return { ok: true as const, notified };
        }),
      },
    };
  }

  it('maps an emission to the SQL args and returns notified recipients', async () => {
    const { exec, calls } = fakeExec(['LEAD-1', 'LEAD-2']);
    const notified = await emit(exec, {
      event: EVENTS.ComplaintLogged,
      entityType: 'complaints',
      entityId: 'CPL-202607-0001',
      actor: 'EMP-9',
      division: 'Account',
    });
    expect(notified).toEqual(['LEAD-1', 'LEAD-2']);
    expect(calls[0]).toEqual({
      event: 'm6.complaint.logged',
      entityType: 'complaints',
      entityId: 'CPL-202607-0001',
      actor: 'EMP-9',
      deepLink: '',
      division: 'Account',
      explicit: [],
      notifyActor: false,
    });
  });

  it('passes explicit recipients + notifyActor through', async () => {
    const { exec, calls } = fakeExec(['EMP-1']);
    await emit(exec, {
      event: EVENTS.PerformancePublished,
      entityType: 'performance_scores',
      entityId: 'PERF-202607-0001',
      actor: 'SYSTEM',
      explicitRecipients: ['EMP-1'],
      notifyActor: true,
      deepLink: '/perf/PERF-202607-0001',
    });
    expect(calls[0].explicit).toEqual(['EMP-1']);
    expect(calls[0].notifyActor).toBe(true);
    expect(calls[0].deepLink).toBe('/perf/PERF-202607-0001');
  });

  it('rejects an uncataloged event before touching the DB', async () => {
    const { exec } = fakeExec([]);
    // @ts-expect-error — deliberately passing an uncataloged event at runtime.
    await expect(emit(exec, { event: 'm0.nope', entityType: 'e', entityId: '1', actor: 'A' })).rejects.toThrow(
      /unknown event/,
    );
    expect(exec.notifyEmit).not.toHaveBeenCalled();
  });
});
