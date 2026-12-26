'use client';

import { use, useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { errorMessage } from '@/lib/api';
import { createInterview } from '@/lib/interview';
import { useAuth } from '@/lib/auth-context';
import PlanGatePanel from '@/components/PlanGatePanel';
import { KewajibanLaporanPdt } from '@/components/PdtWajib';
import {
  BRIEF_DIVISIONS,
  briefDivisionLabel,
  GMV_ADJ_APPROVED,
  GMV_ADJ_PENDING,
  GMV_TOLERANCE,
  PRIORITIES,
  SERVICE_AWAITING_ONBOARDING,
  STRATEGY_APPROVED,
  TASK_CATALOG,
  TIER_LABELS,
  createBrief,
  getService,
  isAccountLead,
  isAccountStaff,
  isReadOnlyOD,
  listServiceBriefs,
  listStrategies,
  nextOnboardingStep,
  setStrategyRequirement,
  type Brief,
  type DivisionTask,
  type ServiceQueueRow,
  type Strategy,
} from '@/lib/account';
import StatusBadge from '@/components/StatusBadge';
import { briefDisplayStatus, creativeNeedLabel, CREATIVE_NEED_LABEL, CREATIVE_NEED_TYPES } from '@/lib/brief';
import { formatIDR } from '@/lib/money';
import { createStrategi, listStrategi, type Strategi } from '@/lib/strategi';
import { getContract, type Contract } from '@/lib/contract';
import { isEditable as isStrategiEditable } from '@/lib/strategi-sections';
import PlanPeriodsPanel from '@/components/strategi/PlanPeriodsPanel';

/**
 * QA(SESI31): the DECIDED delivery path is `STRG-` (M6A Strategi) + M6B (Plan),
 * not the M6 §4 `STR-` "Strategy & Plan". The lookalike STR- controls are hidden
 * from the Service hub so a QA user follows the 5-step flow (Riset Awal →
 * Interview → Strategi STRG- → Plan → Brief) without picking the wrong-but-
 * similar form.
 *
 * STR- is NOT retired (SESI31 keputusan #6, jebakan #7: "jangan matikan jalur
 * STR- sebelum UI web-internal pindah"). Its code and Brief gate stay wired —
 * flip this to `true` to expose the legacy STR- create/card/override controls
 * again (e.g. to QA the manual Brief path on a service that already has an
 * approved STR-). Retiring STR- for real is a separate DECISIONS.md entry.
 */

/**
 * QA(SESI31): the Service hub carries TWO "Kelola Klien" cards — the primary one
 * ("Riset Awal, Interview & Kualifikasi") actually STARTS the decided flow
 * (langkah 2–3: opens the riset-awal/interview session tied to THIS service),
 * while this second card is only a deep-link to the client page's interview tab
 * (the older per-client model). Two same-named cards confuse QA, so the
 * redundant shortcut is hidden. The client page stays reachable from the header
 * client link and the nav — flip to `true` to restore the convenience shortcut.
 */
const SHOW_CLIENT_INTERVIEW_SHORTCUT = false;

/** The human label for a stored task-satuan (divisi, jenis), or the raw jenis. */
function taskLabel(divisi: string, jenis: string): string {
  return (TASK_CATALOG[divisi] ?? []).find((t) => t.jenis === jenis)?.label ?? jenis;
}

/** Whether a task-satuan quota is a Rupiah amount (Ads spend) rather than a count. */
function taskIsMoney(divisi: string, jenis: string): boolean {
  return (TASK_CATALOG[divisi] ?? []).find((t) => t.jenis === jenis)?.money ?? false;
}

export default function ServiceHubPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { role } = useAuth();
  const readOnly = isReadOnlyOD(role);
  // Write forms (create Strategy/Brief, requirement override) belong to the
  // Account division (owner AM/lead) or Director — strategy.go:220-223,
  // brief.go:219-222. Execution-division staff/leads see this hub read-only;
  // owner-AM check stays server-side (final authority, CLAUDE.md #6).
  const canWrite =
    !readOnly && (isAccountStaff(role) || isAccountLead(role) || !!role?.director);
  // Interview ("Kelola Klien" tab 1) is managed per-CLIENT, not per-service — the
  // create/open entry point lives on the client page (mirrors its canManageInterview
  // gate: assigned AM / Account lead / Director). This page only offers a shortcut
  // there, so a reader who lands on the Service hub can reach the interview without
  // navigating back to the client. No new API path — route-parity KNOWN_GAPS stays empty.
  const canManageInterview = isAccountStaff(role) || isAccountLead(role) || !!role?.director;
  // Clearing an out-of-tolerance GMV adjustment is the SPV/Head Account/Director
  // "ACC" gate (QA revisi) — the same authority level as Strategy approval.
  const canApproveGmv = !readOnly && (isAccountLead(role) || !!role?.director);

  const [briefs, setBriefs] = useState<Brief[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // The Service row itself. Before it was fetched, this page inferred the
  // execution path from "does a Strategy row exist" — which reads a plan-gated
  // Service nobody has drafted yet as Direct, so it offered a Brief form the
  // server always rejected with [layanan ini wajib memiliki Strategy & Plan …].
  const [service, setService] = useState<ServiceQueueRow | null>(null);
  const [serviceError, setServiceError] = useState<string | null>(null);

  const [strategy, setStrategy] = useState<Strategy | null>(null);
  const [strategyError, setStrategyError] = useState<string | null>(null);
  // M6A Strategi (STRG-) — a different entity from `strategy` above; see the
  // card comment. Listed rather than singled out because Rule 13 makes versions
  // ROWS, so a Service legitimately has several.
  // `null` = not read yet, or the read FAILED — deliberately NOT `[]`, which is
  // the answer "this Service has none" and is what opens the create door below.
  // O78: `listStrategi` answered 500 in production for days (the O76 migration
  // was merged with its code but never applied, so `ct.target_gmv_bulanan` did
  // not exist), and this hub read that failure as "Belum ada Strategi" — hiding
  // the Draft `STRG-` the Service already had behind a create form the server
  // could only ever reject with [strategi untuk kontrak ini sudah ada]. The AM
  // lost every route to the real record. Never offer to create what we failed
  // to look for. Same `T[] | null` idiom as `briefs` above.
  const [strategiList, setStrategiList] = useState<Strategi[] | null>(null);
  const [strategiError, setStrategiError] = useState<string | null>(null);

  // Create Strategi (STRG-) form — the canonical create door, promoted onto the
  // Service hub from the QA compare page (SESI31 keputusan #6). Header fields
  // only; Section A→J is filled on /account/strategi/{id} after creation.
  const [stgDurasi, setStgDurasi] = useState('');
  const [stgMulai, setStgMulai] = useState('');
  const [stgAkhir, setStgAkhir] = useState('');
  const [stgSiklus, setStgSiklus] = useState('');
  const [stgToleransi, setStgToleransi] = useState('20');
  // A-4 (K-2) — the agreement the closing already minted, when there is one.
  // Its window is the authority: durasi + both dates render read-only and are
  // sent back verbatim (`ensureContractForService` refuses a mismatched window
  // with MSG_WINDOW_MISMATCH, so retyping them could only ever go wrong).
  const [contract, setContract] = useState<Contract | null>(null);
  const [stgSubmitting, setStgSubmitting] = useState(false);
  const [stgError, setStgError] = useState<string | null>(null);

  // Create Strategy form
  const [sObjective, setSObjective] = useState('');
  // Structured Target KPI (QA revisi): GMV (auto from client), ROAS, CTR, CVR.
  const [sGmv, setSGmv] = useState('');
  const [sRoas, setSRoas] = useState('');
  const [sCtr, setSCtr] = useState('');
  const [sCvr, setSCvr] = useState('');
  const [sGmvReason, setSGmvReason] = useState('');
  const [sKpiNote, setSKpiNote] = useState('');
  // Task-satuan quotas keyed `${divisi}::${jenis}` (QA revisi).
  const [sTasks, setSTasks] = useState<Record<string, string>>({});
  const [sDivisions, setSDivisions] = useState<string[]>([]);
  const [sOutline, setSOutline] = useState('');
  const [sStart, setSStart] = useState('');
  const [sEnd, setSEnd] = useState('');
  const [sSubmitting, setSSubmitting] = useState(false);
  const [sError, setSError] = useState<string | null>(null);
  const [sMessage, setSMessage] = useState<string | null>(null);

  // GMV approval (SPV/Head Account/Director clears an out-of-tolerance adjustment).
  const [gmvApproving, setGmvApproving] = useState(false);
  const [gmvApproveError, setGmvApproveError] = useState<string | null>(null);

  // Strategy requirement override
  const [reqValue, setReqValue] = useState(false);
  const [reqReason, setReqReason] = useState('');
  const [reqSubmitting, setReqSubmitting] = useState(false);
  const [reqError, setReqError] = useState<string | null>(null);
  const [reqMessage, setReqMessage] = useState<string | null>(null);

  // Interview ("Kelola Klien") launch — a write action for the same Account
  // door as the Brief/Strategy forms (mirrors canWriteInterview server-side).
  const [creatingInterview, setCreatingInterview] = useState(false);
  const [interviewError, setInterviewError] = useState<string | null>(null);

  // Create Brief form
  const [bTitle, setBTitle] = useState('');
  const [bDivision, setBDivision] = useState<string>(BRIEF_DIVISIONS[0]);
  const [bDeliverable, setBDeliverable] = useState('');
  const [bQty, setBQty] = useState('');
  const [bDue, setBDue] = useState('');
  const [bPriority, setBPriority] = useState<string>(PRIORITIES[1]);
  const [bRecurring, setBRecurring] = useState(false);
  const [bFreq, setBFreq] = useState('');
  const [bCount, setBCount] = useState('');
  const [bEnd, setBEnd] = useState('');
  const [bInstructions, setBInstructions] = useState('');
  const [bRefs, setBRefs] = useState('');
  const [bAddendum, setBAddendum] = useState(false);
  // A-req-1 (KOL #1) — jendela campaign + budget sebagai FIELD, bukan kalimat
  // yang diselipkan ke `instructions`. Kolomnya sudah ada sejak F-4.
  const [bMulai, setBMulai] = useState('');
  const [bAkhir, setBAkhir] = useState('');
  const [bBudget, setBBudget] = useState('');
  // A-req-2 (K-3) — Brief Creative sumber aset untuk Brief Ads.
  const [bSumber, setBSumber] = useState('');
  // LSEB-28 — Jenis Kebutuhan Creative, wajib bila Divisi Tujuan = Creative.
  const [bJenis, setBJenis] = useState('');
  const [bSubmitting, setBSubmitting] = useState(false);
  const [bError, setBError] = useState<string | null>(null);
  const [bMessage, setBMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await listServiceBriefs(id);
      setBriefs(res.data);
    } catch (err) {
      setLoadError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  const loadService = useCallback(async () => {
    setServiceError(null);
    try {
      const svc = await getService(id);
      setService(svc);
      // The override control shows the CURRENT effective requirement, so the AM
      // sees what they are changing instead of a checkbox that always reads "no".
      setReqValue(svc.requires_strategy_plan);
      // Target GMV flows down from the client's expectation (QA revisi). Prefill
      // it only while untouched, so a value the AM already typed is never clobbered.
      if (svc.client_target_gmv) {
        setSGmv((prev) => (prev === '' ? svc.client_target_gmv ?? '' : prev));
      }
    } catch (err) {
      setServiceError(errorMessage(err));
    }
  }, [id]);

  const loadStrategy = useCallback(async () => {
    setStrategyError(null);
    try {
      const res = await listStrategies();
      setStrategy(res.data.find((s) => s.service_id === id) ?? null);
    } catch (err) {
      setStrategyError(errorMessage(err));
    }
  }, [id]);

  const loadStrategi = useCallback(async () => {
    setStrategiError(null);
    try {
      setStrategiList(await listStrategi(id));
    } catch (err) {
      // Back to "unknown", not to an empty list — a stale success from an
      // earlier load must not keep the create door open either.
      setStrategiList(null);
      setStrategiError(errorMessage(err));
    }
  }, [id]);

  useEffect(() => {
    load();
    loadService();
    loadStrategy();
    loadStrategi();
  }, [load, loadService, loadStrategy, loadStrategi]);

  // A-4: once the Service read lands, pull the agreement it hangs under and
  // prefill the window from it. Failure is deliberately SILENT and leaves the
  // fields editable — the AM falls back to typing the window, which is strictly
  // better than a Strategi they cannot create at all.
  useEffect(() => {
    const contractId = service?.contract_id ?? null;
    if (contractId === null) {
      setContract(null);
      return;
    }
    let live = true;
    getContract(contractId)
      .then((c) => {
        if (!live) return;
        setContract(c);
        setStgDurasi(String(c.durasi_bulan));
        setStgMulai(c.tanggal_mulai);
        setStgAkhir(c.tanggal_akhir);
      })
      .catch(() => {
        if (live) setContract(null);
      });
    return () => {
      live = false;
    };
  }, [service?.contract_id]);

  function toggleSDivision(div: string) {
    setSDivisions((prev) => (prev.includes(div) ? prev.filter((d) => d !== div) : [...prev, div]));
  }

  // The client's expectation and the AM's deviation from it, for the ±20% gate UI.
  const clientGmv = service?.client_target_gmv ? Number(service.client_target_gmv) : 0;
  const gmvNum = sGmv.trim() === '' ? clientGmv : Number(sGmv);
  const gmvDeviation = clientGmv > 0 && !Number.isNaN(gmvNum) ? (gmvNum - clientGmv) / clientGmv : 0;
  const gmvOutOfTolerance = clientGmv > 0 && Math.abs(gmvDeviation) > GMV_TOLERANCE + 1e-9;

  /** Build division_tasks from the selected divisions' non-empty quota inputs. */
  function collectTasks(): DivisionTask[] {
    const tasks: DivisionTask[] = [];
    for (const divisi of sDivisions) {
      for (const t of TASK_CATALOG[divisi] ?? []) {
        const jumlah = (sTasks[`${divisi}::${t.jenis}`] ?? '').trim();
        if (jumlah !== '') tasks.push({ divisi, jenis: t.jenis, jumlah });
      }
    }
    return tasks;
  }


  async function handleCreateStrategi(e: FormEvent) {
    e.preventDefault();
    setStgError(null);
    setStgSubmitting(true);
    try {
      // Prints STRG- (and, if the Service has no contract yet, a CTR- via
      // ensureContractForService). Both are audit-logged, no delete path.
      const res = await createStrategi(id, {
        durasi_kontrak_bulan: Number(stgDurasi),
        tanggal_mulai_kontrak: stgMulai,
        tanggal_akhir_kontrak: stgAkhir,
        tanggal_mulai_siklus: stgSiklus.trim() === '' ? null : stgSiklus,
        toleransi_over_persen: stgToleransi.trim() === '' ? null : Number(stgToleransi),
      });
      await loadStrategi();
      // Continue into Section A→J — the header alone is not a usable Strategi.
      router.push(`/account/strategi/${res.id}`);
    } catch (err) {
      setStgError(errorMessage(err));
      setStgSubmitting(false);
    }
  }


  async function handleOverride(e: FormEvent) {
    e.preventDefault();
    setReqError(null);
    setReqMessage(null);
    setReqSubmitting(true);
    try {
      const res = await setStrategyRequirement(id, reqValue, reqReason);
      setReqMessage(
        res.requires_strategy_plan
          ? 'Layanan tetap wajib Riset Awal & Strategi.'
          : 'Layanan dipindahkan ke jalur tanpa Strategi — Brief bisa langsung dibuat.',
      );
      setReqReason('');
      // The execution path just changed — refetch so the header, the next-step
      // hint and the Brief form stop describing the old path.
      await loadService();
    } catch (err) {
      setReqError(errorMessage(err));
    } finally {
      setReqSubmitting(false);
    }
  }

  // The EFFECTIVE gate from the Service row (override ∨ MSL pin, M6-OA-1) — the
  // same value `guardBriefCreation` enforces server-side. The old "a Strategy row
  // exists" guess is kept only as a fallback for the window where the Service read
  // failed (e.g. an execution-division actor who may read Briefs but not the
  // Service), so the page degrades instead of mislabelling everything Direct.
  const planGated = service ? service.requires_strategy_plan : strategy !== null;
  const approvedStrategy = strategy?.status === STRATEGY_APPROVED ? strategy : null;
  // The decided M6A/M6B bridge: once a Strategi (STRG-) is Aktif, its contract's
  // Plan periods carry the one-click "warisi jadi Brief" door (RAB-16) — the
  // AM never has to retype kuota/divisi/hasil that Plan already holds. Only an
  // Aktif Strategi has generated periods, so this stays null until then.
  const strgActiveContractId = strategiList?.find((st) => st.status === 'Aktif')?.contract_id ?? null;
  // Pensiunnya `STR-` (ketokan 2026-09-08) membuat `approvedStrategy` selamanya
  // null di jalur yang diputuskan, jadi gerbang form Brief di bawah harus
  // membaca STRG- — kalau tidak, satu-satunya jalur yang hidup justru yang
  // tidak pernah membuka formnya.
  const strgAktif = strategiList?.some((st) => st.status === 'Aktif') ?? false;
  // The §4 write door is only open at [Awaiting Onboarding] (
  // setStrategyRequirement both reject otherwise, MSG_SERVICE_NOT_AWAITING). When
  // the Service read is unavailable, fall back to permissive and let the server
  // answer — hiding a control that would have worked is the worse failure.
  const awaitingOnboarding = service ? service.status === SERVICE_AWAITING_ONBOARDING : true;
  const step = service ? nextOnboardingStep(service) : null;

  async function handleOpenInterview() {
    if (!service) return;
    // Opening Kelola Klien STARTS riset awal (langkah 1); the call resumes the
    // CLIENT's open session if there is one, so the clock is never reset.
    // Amandemen O57 (2026-12-11): one Interview per client, covering every
    // Service/platform — not one per Service.
    if (!window.confirm('Mulai Riset & Interview untuk klien ini (satu sesi untuk semua layanan)? Riset awal mulai terhitung sejak sekarang.')) {
      return;
    }
    setInterviewError(null);
    setCreatingInterview(true);
    try {
      // Client-level session (service_id = null): the form is multi-service.
      const detail = await createInterview({ client_id: service.client_id, service_id: null });
      router.push(`/account/interview/${detail.interview.id}`);
    } catch (err) {
      setInterviewError(errorMessage(err));
      setCreatingInterview(false);
    }
  }

  /**
   * Prefill the Brief form from one approved-Plan task-satuan (QA revisi). The AM
   * should not re-type quotas the Plan already committed to — clicking a task loads
   * its division, a sensible title, the deliverable, and the target quantity, and
   * the AM only completes what the Plan does not carry (due date, priority,
   * instructions). PIC is NOT among them since K-1 — see the form below.
   */
  function prefillBriefFromTask(t: DivisionTask) {
    const label = taskLabel(t.divisi, t.jenis);
    setBDivision(t.divisi);
    setBTitle(`${t.divisi} — ${label}`);
    setBDeliverable(label);
    setBQty(t.jumlah);
    setBError(null);
    setBMessage(
      `Form terisi dari Strategy & Plan (${t.divisi} · ${label}). Lengkapi due date dan detail lain, lalu buat Brief.`,
    );
  }

  async function handleCreateBrief(e: FormEvent) {
    e.preventDefault();
    setBError(null);
    setBMessage(null);
    if (bDivision === 'Creative' && bJenis === '') {
      setBError('[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]');
      return;
    }
    setBSubmitting(true);
    try {
      const res = await createBrief(id, {
        title: bTitle,
        // Plan-gated: locked to the APPROVED Strategy only (brief gotcha #6,
        // ErrBriefStrategyMismatch) — never fall back to a non-approved draft.
        strategy_id: planGated ? (approvedStrategy?.id ?? '') : '',
        assigned_division: bDivision,
        // K-1: DIVISI saja. PIC-nya ditetapkan lead divisi tujuan sesudah Brief
        // diterima (`task.assignPic`), dan server MENOLAK `assigned_pic` di sini
        // — jadi mengirimnya "untuk aman" justru membuat pembuatan Brief gagal.
        deliverable_type: bDeliverable,
        quantity_target: Number(bQty),
        due_date: bDue,
        priority: bPriority,
        recurring: bRecurring,
        recurring_frequency: bRecurring ? bFreq : undefined,
        recurring_count: bRecurring ? Number(bCount) : undefined,
        recurring_end_date: bRecurring ? bEnd : undefined,
        instructions: bInstructions || undefined,
        reference_attachments: bRefs || undefined,
        is_addendum: planGated ? bAddendum : undefined,
        // Dikirim hanya kalau diisi: '' berarti "tidak dipakai", dan mengirim
        // string kosong ke kolom tanggal akan ditolak server.
        tanggal_mulai: bMulai || undefined,
        tanggal_akhir: bAkhir || undefined,
        budget: bBudget || undefined,
        // K-3 hanya berlaku untuk Brief Ads; divisi lain nol penunjuk sumber.
        source_creative_brief_id: bDivision === 'Ads' && bSumber ? bSumber : undefined,
        // LSEB-28 — hanya Creative; divisi lain ditolak server bila dikirim.
        creative_need_type: bDivision === 'Creative' ? bJenis : undefined,
      });
      setBMessage(`Brief ${res.id} berhasil dibuat.`);
      setBTitle('');
      setBDeliverable('');
      setBQty('');
      setBDue('');
      setBInstructions('');
      setBRefs('');
      setBAddendum(false);
      setBMulai('');
      setBAkhir('');
      setBBudget('');
      setBSumber('');
      setBJenis('');
      await load();
    } catch (err) {
      setBError(errorMessage(err));
    } finally {
      setBSubmitting(false);
    }
  }

  if (loading) return <div className="pageLoading">Memuat...</div>;

  if (loadError || briefs === null) {
    return (
      <div className="stack">
        <Link href="/account" className="muted">&larr; Kembali ke Account</Link>
        <div className="alert alertError" role="alert">{loadError ?? 'Layanan tidak ditemukan.'}</div>
      </div>
    );
  }

  return (
    <div className="stack">
      <div>
        <Link href="/account" className="muted">&larr; Kembali ke Account</Link>
      </div>

      <div>
        <h1>{service ? service.name : `Layanan ${id}`}</h1>
        <p className="muted">
          {service ? (
            <>
              {id} &middot;{' '}
              <Link href={`/clients/${encodeURIComponent(service.client_id)}`}>
                {service.toko || service.client_id}
              </Link>
            </>
          ) : (
            id
          )}
          {' '}&mdash; Riset Awal, Strategi &amp; Brief untuk layanan ini.
        </p>
        {/* The QA compare page (STR- vs STRG-) stays reachable only while the
            legacy STR- path is exposed — for everyone else it is noise that
            invites picking the retired-in-practice entity. */}
      </div>

      {/* Orientation: the decided delivery path (SESI31). Keeps a QA user on the
          5-step flow instead of hunting for the right form. */}
      <div className="alert alertInfo" role="status">
        <strong>Alur layanan (5 langkah):</strong> Riset Awal → Interview → Strategi
        (STRG-, perlu ACC Head/SPV) → Plan → Brief satu-klik. Mulai dari{' '}
        <strong>&ldquo;Mulai Riset &amp; Interview&rdquo;</strong> di bawah.
      </div>

      {serviceError && <div className="alert alertError" role="alert">{serviceError}</div>}

      {/* The onboarding state of THIS service, in the order the gates run. It
          names the next door explicitly: the AM's complaint was never that the
          forms were missing, it was that nothing said which one applies. */}
      {service && (
        <section className="card">
          <div className="cardHeader">
            <h2>Status Kelola Klien</h2>
            <StatusBadge status={service.status} />
          </div>
          <div className="grid2">
            <div>
              <div className="muted" style={{ fontSize: 12 }}>Jalur Eksekusi</div>
              <div>
                {service.plan_determination_pending
                  ? 'Belum ditentukan — isi form Penentuan Kebutuhan Plan'
                  : service.requires_strategy_plan
                    ? 'Plan-gated (wajib Strategy & Plan)'
                    : 'Direct (tanpa Plan)'}
                {service.overridden && (
                  <span className="muted" style={{ fontSize: 12 }}>
                    {' '}&middot; override dari pin MSL (
                    {service.pinned_requires_strategy_plan ? 'wajib' : 'tidak wajib'})
                  </span>
                )}
              </div>
              <div className="muted" style={{ fontSize: 12 }}>
                Tier katalog: {TIER_LABELS[service.plan_tier]}
              </div>
            </div>
            <div>
              <div className="muted" style={{ fontSize: 12 }}>Langkah Berikutnya</div>
              <div>{step?.label ?? '—'}</div>
            </div>
            <div>
              <div className="muted" style={{ fontSize: 12 }}>Jumlah Brief</div>
              <div>{service.brief_count}</div>
            </div>
            <div>
              <div className="muted" style={{ fontSize: 12 }}>AM Pemilik</div>
              <div>{service.assigned_am_id || 'Belum ditugaskan'}</div>
            </div>
          </div>
          {/* A-3: the two paths reach `await_approval` from different records, so
              the copy names the right one. Both are approved by SPV/Head
              Account; sending the AM to look for a "Plan" when what is pending
              is their STRG- is the kind of small mismatch that makes them ask
              whether they submitted anything at all. */}
          {step?.kind === 'await_approval' && (
            <p className="muted" style={{ fontSize: 13 }}>
              {service.strategi_id !== null ? (
                <>
                  Strategi <strong>{service.strategi_id}</strong> sudah diajukan. Persetujuan ada di
                  SPV/Head Account (M6A §5.7) &mdash; Brief baru bisa dibuat setelah Strategi disetujui.
                </>
              ) : (
                <>
                  Plan sudah diajukan. Persetujuan ada di SPV/Head Account (M6 §4 Rule 4) &mdash; Brief baru bisa
                  dibuat setelah Plan disetujui.
                </>
              )}
            </p>
          )}
        </section>
      )}

      {/* PDT-WAJIB-STRG — `key` memuat ulang kartu begitu jalur STRG layanan berubah. */}
      {service && (
        <KewajibanLaporanPdt
          key={`${service.requires_strategy_plan}-${service.plan_determination_pending}`}
          serviceId={id}
        />
      )}

      {/* "Riset & Interview Klien" launch. The interview qualifies the client and
          feeds the Strategy that follows, so its entry point belongs on the
          Service hub too — not only on the Client Record. Without a door here the
          page reads as "view only" for a step the AM actually starts from here. */}
      {service && canWrite && (
        <section className="card">
          <div className="cardHeader">
            <h2>Riset &amp; Interview Klien &middot; Riset Awal, Interview &amp; Kualifikasi</h2>
          </div>
          {interviewError && <div className="alert alertError" role="alert">{interviewError}</div>}
          <p className="muted" style={{ fontSize: 13 }}>
            Tiga langkah: <strong>riset awal</strong> (login toko klien &amp; catat data baseline),
            <strong>interview</strong> (Blok A–B, kualifikasi — skor &amp; verdict advisory), lalu
            <strong>strategi</strong>. Waktu riset awal mulai terhitung begitu halaman dibuka. Sesi
            ditautkan ke layanan ini.
          </p>
          <button
            type="button"
            className="btn btnPrimary"
            disabled={creatingInterview}
            onClick={handleOpenInterview}
          >
            {creatingInterview ? 'Membuka…' : 'Mulai Riset & Interview'}
          </button>
        </section>
      )}

      {/* LSEB-48 (keputusan pemilik 2026-12-17) — kasus khusus: SPV/Head Account
          atau Director boleh memindahkan layanan ber-tier Plan Wajib ke jalur
          tanpa Strategi (langsung Buat Brief), dengan alasan tertulis yang masuk
          audit (`strategy_requirement_override`). AM/staff tidak melihat pintu
          ini dan server tetap menolak mereka (MSG_TIER_LOCKED). */}
      {service &&
        !readOnly &&
        (isAccountLead(role) || !!role?.director) &&
        service.status === SERVICE_AWAITING_ONBOARDING &&
        service.plan_tier === 'plan_wajib' &&
        service.requires_strategy_plan && (
          <section className="card">
            <div className="cardHeader">
              <h2>Kasus khusus &middot; Jalur tanpa Strategi</h2>
            </div>
            <p className="muted" style={{ fontSize: 13 }}>
              Layanan ini <strong>wajib Riset Awal &amp; Strategi</strong> sebelum Brief. Untuk kasus
              khusus, SPV/Head Account atau Director dapat memindahkannya ke jalur langsung Buat
              Brief. Alasan wajib diisi dan tercatat di riwayat layanan.
            </p>
            <form className="form" onSubmit={handleOverride}>
              {reqError && <div className="alert alertError" role="alert">{reqError}</div>}
              {reqMessage && <div className="alert alertSuccess" role="status">{reqMessage}</div>}
              <div className="field">
                <label htmlFor="req-reason">Alasan kasus khusus</label>
                <input
                  id="req-reason"
                  required
                  value={reqReason}
                  onChange={(e) => setReqReason(e.target.value)}
                />
              </div>
              <div>
                <button type="submit" className="btn btnSecondary" disabled={reqSubmitting}>
                  {reqSubmitting ? 'Menyimpan…' : 'Pindahkan ke jalur tanpa Strategi'}
                </button>
              </div>
            </form>
          </section>
        )}

      {/* M6C — the plan-gate determination. Mounted ABOVE Strategy & Plan because
          it is the gate that decides whether a Strategy is needed at all. Shown
          for every tier (read-only on the two locked ones) so the AM can see why
          there is or is not a form. */}
      {service && (
        <PlanGatePanel
          serviceId={id}
          canWrite={canWrite}
          canDeescalate={!readOnly && (isAccountLead(role) || !!role?.director)}
          onDecided={async () => {
            // The execution path just changed — refetch so the header, the next
            // step and the Brief form stop describing the old path.
            await loadService();
            await loadStrategy();
          }}
        />
      )}


      {/* M6A Strategi (STRG-) — the DECIDED strategy entity (SESI31 keputusan #6).
          This is the canonical card; the M6 §4 STR- "Strategy & Plan" card above
          is hidden by default so the two lookalikes no longer compete. The create
          door (below) was promoted here from the QA page — `/account/strategi/{id}`
          has no other entry point. */}
      <section className="card">
        <div className="cardHeader">
          <h2>Strategi (STRG-)</h2>
        </div>
        {strategiError && <div className="alert alertError" role="alert">{strategiError}</div>}
        {strategiList === null ? (
          <p className="muted">
            {strategiError
              ? 'Daftar Strategi gagal dimuat, jadi belum diketahui apakah layanan ini sudah punya Strategi. Muat ulang halaman — jangan buat Strategi baru sebelum daftar ini tampil.'
              : 'Memuat Strategi…'}
          </p>
        ) : strategiList.length === 0 ? (
          <p className="muted">Belum ada Strategi untuk layanan ini.</p>
        ) : (
          <div className="stack" style={{ gap: 6 }}>
            {strategiList.map((st) => {
              // Draft / Draft Revisi still need Section A→J filled in and then
              // submitted — the strategi ID link alone was too easy to miss (QA
              // revisi: "masih draft dan tidak menemukan tombol untuk
              // melanjutkan"). Give those an explicit call-to-action; other
              // statuses just get "Buka". The status check mirrors the strategi
              // form page's own `isEditable`, so the two never disagree about
              // which statuses are still editable.
              const stillDraft = isStrategiEditable(st.status);
              return (
                <div
                  key={st.id}
                  className="row"
                  style={{ justifyContent: 'space-between', alignItems: 'center', gap: 8 }}
                >
                  <div>
                    <Link href={`/account/strategi/${st.id}`}>{st.id}</Link>
                    <div className="muted" style={{ fontSize: 12 }}>versi {st.versi_no}</div>
                  </div>
                  <div className="row" style={{ gap: 8, alignItems: 'center' }}>
                    <StatusBadge status={st.status} />
                    <Link
                      href={`/account/strategi/${st.id}`}
                      className={stillDraft ? 'btn btnPrimary btnSm' : 'btn btnSecondary btnSm'}
                    >
                      {stillDraft ? 'Lanjutkan pengisian' : 'Buka'}
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Canonical create door (promoted from the QA page). Header fields only;
            Section A→J is completed on the Strategi page after creation.
            QA revisi 2026-08-27 (pemilik): show this door for EVERY Service that
            is not conclusively no-Plan — plan-gated already, OR still undecided
            (`ditentukan_am`, G-B never answered). Only a Service that genuinely
            does not need Strategi & Plan (locked `tanpa_plan` with no
            escalation, or already decided `tanpa_plan`) hides it. Clicking this
            button IS the AM's decision to create a Plan for an undecided
            Service — `createStrategi` (packages/domain/src/strategi.ts) records
            that as an M6-OA-1 override the same way a manual one is recorded,
            so no separate Penentuan Kebutuhan Plan form has to be filled first.
            (`awaitingOnboarding` was dropped earlier the same day: a Service
            that left [Awaiting Onboarding] before ever getting a Strategi
            showed "Belum ada Strategi" with no way to open one — `createStrategi`
            has no such status check server-side.) See `docs/DECISIONS.md`
            2026-08-27. */}
        {canWrite &&
          (planGated || service?.plan_determination_pending) &&
          strategiList !== null &&
          strategiList.length === 0 && (
            <form className="form" onSubmit={handleCreateStrategi} style={{ marginTop: 12 }}>
              <div className="alert alertInfo" role="status">
                {service?.plan_determination_pending ? (
                  <>
                    Kebutuhan Plan untuk layanan ini belum pernah ditentukan &mdash; membuat Strategi
                    di sini ADALAH keputusannya: layanan akan langsung tercatat <strong>Butuh
                    Plan</strong>. Kalau ternyata layanan ini tidak perlu Plan, jangan tekan tombol
                    ini &mdash; biarkan saja tanpa Strategi.
                  </>
                ) : (
                  <>Membuat header Strategi (<code>STRG-</code>) untuk layanan ini</>
                )}
                {' '}&mdash; kalau belum ada kontrak, satu <code>CTR-</code> ikut dibuat. Lanjutkan
                Section A→J di halaman Strategi setelah ini. Perlu ACC Head/SPV sebelum aktif.
              </div>
              {stgError && <div className="alert alertError" role="alert">{stgError}</div>}
              {/* A-4 (ketokan K-2, 2026-09-07) — durasi + jendela kontrak TIDAK
                  lagi diketik di sini kalau kontraknya sudah ada. Sales
                  menetapkannya saat closing (dari katalog, atau override
                  ber-alasan), dan angka itulah yang jadi acuan setiap batas
                  periode Plan. Kolomnya tetap ditampilkan — AM perlu melihat
                  jendela yang dia pakai — tapi dibaca saja. Kalau layanan ini
                  belum bernaung kontrak (deal isinya layanan sekali jadi saja,
                  atau closing sebelum A-4), kolomnya tetap bisa diisi: mengunci
                  di situ berarti AM tidak bisa membuat Strategi sama sekali. */}
              {contract !== null && (
                <div className="alert alertInfo" role="status">
                  Jendela kontrak diambil dari <strong>{contract.id}</strong> yang dibuat saat closing
                  &mdash; durasi dan kedua tanggal di bawah hanya bisa dibaca. Perubahan jendela
                  dilakukan di kontraknya, bukan di sini.
                </div>
              )}
              <div className="formRow">
                <div className="field">
                  <label htmlFor="stg-durasi">Durasi kontrak (bulan)</label>
                  <input
                    id="stg-durasi"
                    type="number"
                    min="1"
                    required
                    readOnly={contract !== null}
                    disabled={contract !== null}
                    value={stgDurasi}
                    onChange={(e) => setStgDurasi(e.target.value)}
                  />
                  <span className="muted" style={{ fontSize: 12 }}>
                    {contract !== null
                      ? 'Ditetapkan saat closing (K-2). Menentukan berapa periode Plan lahir saat Strategi disetujui (M6B Rule 1).'
                      : 'Menentukan berapa periode Plan lahir saat Strategi disetujui (M6B Rule 1).'}
                  </span>
                </div>
                <div className="field">
                  <label htmlFor="stg-toleransi">Toleransi over-komitmen (%)</label>
                  <input
                    id="stg-toleransi"
                    type="number"
                    min="0"
                    step="1"
                    value={stgToleransi}
                    onChange={(e) => setStgToleransi(e.target.value)}
                  />
                  <span className="muted" style={{ fontSize: 12 }}>M6A D16 &mdash; default 20.</span>
                </div>
              </div>
              <div className="formRow">
                <div className="field">
                  <label htmlFor="stg-mulai">Tanggal mulai kontrak</label>
                  <input
                    id="stg-mulai"
                    type="date"
                    required
                    readOnly={contract !== null}
                    disabled={contract !== null}
                    value={stgMulai}
                    onChange={(e) => setStgMulai(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label htmlFor="stg-akhir">Tanggal akhir kontrak</label>
                  <input
                    id="stg-akhir"
                    type="date"
                    required
                    readOnly={contract !== null}
                    disabled={contract !== null}
                    value={stgAkhir}
                    onChange={(e) => setStgAkhir(e.target.value)}
                  />
                </div>
              </div>
              <div className="field">
                <label htmlFor="stg-siklus">Tanggal mulai siklus (G-0, opsional)</label>
                <input
                  id="stg-siklus"
                  type="date"
                  value={stgSiklus}
                  onChange={(e) => setStgSiklus(e.target.value)}
                />
                <span className="muted" style={{ fontSize: 12 }}>
                  Kosongkan untuk memakai tanggal mulai kontrak. Beku setelah periode 1 tutup (Rule 17).
                </span>
              </div>
              <div>
                {/* LSEB-48 (keputusan pemilik 2026-12-17): Riset Awal → Strategi.
                    Server menolak createStrategi tanpa Riset Awal yang disubmit
                    (MSG_RISET_AWAL_BELUM_SELESAI); tombol dikunci di sini supaya
                    AM diarahkan ke langkahnya, bukan ke pesan error. */}
                {service?.riset_awal_selesai === false && (
                  <div className="alert alertWarning" role="status" style={{ marginBottom: 8 }}>
                    Riset Awal klien ini belum selesai. Selesaikan dan submit Riset Awal lewat
                    tombol <strong>Mulai Riset &amp; Interview</strong> di atas, lalu kembali ke sini
                    untuk membuat Strategi.
                  </div>
                )}
                <button
                  type="submit"
                  className="btn btnPrimary"
                  disabled={stgSubmitting || service?.riset_awal_selesai === false}
                >
                  {stgSubmitting ? 'Membuat…' : 'Buat Strategi (STRG-)'}
                </button>
              </div>
            </form>
          )}
      </section>

      {/* "Riset & Interview Klien" shortcut. Interview is a per-CLIENT record
          (M6 Interview §I1), so the create/open door stays on the client page;
          this is only a deep-link there so the Service hub is not a dead end for
          someone who needs the client's qualification. Hidden by default (SESI31)
          as a duplicate of the primary "Riset & Interview Klien" card above. */}
      {SHOW_CLIENT_INTERVIEW_SHORTCUT && service && canManageInterview && (
        <section className="card">
          <div className="cardHeader">
            <h2>Riset &amp; Interview Klien</h2>
          </div>
          <p className="muted" style={{ fontSize: 13 }}>
            Interview &amp; kualifikasi dikelola di tingkat klien (bukan per layanan). Buka halaman
            klien untuk membuat / melanjutkan interview, menghitung skor &amp; verdict advisory, dan
            menandai prasyarat.
          </p>
          <Link
            href={`/clients/${encodeURIComponent(service.client_id)}#interview`}
            className="btn btnPrimary btnSm"
          >
            Buka Riset &amp; Interview
          </Link>
        </section>
      )}


      {/* A voided Service (M4-OA-5) has no live path left — createBrief rejects it
          with [brief tidak dapat dibuat untuk layanan pada status ini]. */}
      {canWrite && step?.kind !== 'none' && step?.kind !== 'determine_plan' && (
        <section className="card">
          <div className="cardHeader">
            <h2>Buat Brief</h2>
          </div>
          {/* QA (2026-08-26): Strategi/Plan yang disetujui sebelumnya tidak punya
              pintu langsung di sini — AM harus tahu untuk pindah ke halaman
              Strategi lalu gulir ke panel Periode Plan. Pintasan ini menaruh
              periode Plan (dan pintu "warisi satu-klik" di dalamnya) langsung di
              kartu Buat Brief, supaya kuota/divisi/hasil yang sudah diisi di Plan
              tidak perlu diketik ulang dari nol. */}
          {strgActiveContractId && (
            <div style={{ marginBottom: 12 }}>
              <p className="muted" style={{ fontSize: 12, marginTop: 0 }}>
                Strategi (STRG-) sudah disetujui. Pilih periode Plan di bawah, lalu pakai{' '}
                <strong>&ldquo;Berikan Brief (satu klik)&rdquo;</strong> di halaman periode
                &mdash; kuota, divisi PIC, dan hasil yang diharapkan per baris sudah terisi dari Plan;
                Anda hanya melengkapi jatuh tempo &amp; prioritas.
              </p>
              <PlanPeriodsPanel contractId={strgActiveContractId} />
            </div>
          )}
          {planGated && !approvedStrategy && !strgActiveContractId && (
            <div className="alert alertInfo" role="status">
              Layanan plan-gated: pada alur yang diputuskan, Brief <strong>diwarisi satu-klik dari
              Plan</strong> setelah Strategi (STRG-) disetujui &amp; Plan diaktifkan (M6B). Mulai dari{' '}
              <strong>Strategi (STRG-)</strong> di atas.
            </div>
          )}

          {/* Isi cepat dari Plan yang disetujui (QA revisi): setiap task satuan di
              Strategy & Plan bisa dipakai untuk mengisi form Brief, agar AM tidak
              mengetik ulang kuota yang sudah ditetapkan. */}
          {approvedStrategy && approvedStrategy.division_tasks.length > 0 && (
            <div className="card" style={{ padding: 12, marginBottom: 12 }}>
              <div style={{ fontWeight: 600, marginBottom: 4 }}>
                Isi cepat dari Strategy &amp; Plan &middot;{' '}
                <Link href={`/account/strategies/${approvedStrategy.id}`}>{approvedStrategy.id}</Link>
              </div>
              <p className="muted" style={{ fontSize: 12, marginTop: 0 }}>
                Task satuan per divisi dari Plan yang disetujui. Klik <strong>Gunakan</strong> untuk mengisi
                Divisi, Judul, Deliverable, dan Target &mdash; Anda tinggal melengkapi due date, PIC, prioritas,
                dan detail lainnya.
              </p>
              <div className="stack" style={{ gap: 6 }}>
                {approvedStrategy.division_tasks.map((t) => {
                  const label = taskLabel(t.divisi, t.jenis);
                  const money = taskIsMoney(t.divisi, t.jenis);
                  return (
                    <div
                      key={`${t.divisi}::${t.jenis}`}
                      className="row"
                      style={{ justifyContent: 'space-between', gap: 8, alignItems: 'center' }}
                    >
                      <div style={{ fontSize: 13 }}>
                        {t.divisi} &middot; {label}:{' '}
                        <strong>{money ? formatIDR(t.jumlah) : t.jumlah}</strong>
                      </div>
                      <button
                        type="button"
                        className="btn btnSecondary btnSm"
                        onClick={() => prefillBriefFromTask(t)}
                      >
                        Gunakan
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          {/* Gerbang form Brief. `approvedStrategy` (entitas lama `STR-`) SELAMANYA
              null sejak jalur itu dipensiunkan (ketokan 2026-09-08), jadi kondisi
              ini membaca `strgAktif` — Strategi `STRG-` yang aktif pada kontrak
              layanan ini. Tanpa itu, layanan tergerbang-Plan tidak akan pernah
              melihat formnya, karena satu-satunya syarat yang tersisa mengacu ke
              record yang tidak lagi pernah dibuat. Layanan Direct (nol Strategy
              ID) tidak terpengaruh. */}
          {(!planGated || approvedStrategy || strgAktif) && (
          <form className="form" onSubmit={handleCreateBrief}>
            {bError && <div className="alert alertError" role="alert">{bError}</div>}
            {bMessage && <div className="alert alertSuccess" role="status">{bMessage}</div>}
            <div className="field">
              <label htmlFor="b-title">Judul</label>
              <input id="b-title" required value={bTitle} onChange={(e) => setBTitle(e.target.value)} />
            </div>
            {planGated ? (
              <div className="field">
                <label htmlFor="b-strategy">Strategy ID (plan-gated, terkunci)</label>
                <input
                  id="b-strategy"
                  readOnly
                  value={approvedStrategy?.id ?? ''}
                />
                {!approvedStrategy && (
                  <span className="muted" style={{ fontSize: 12 }}>
                    Strategy &amp; Plan belum disetujui &mdash; Brief hanya dapat dibuat setelah disetujui.
                  </span>
                )}
              </div>
            ) : (
              <p className="muted" style={{ fontSize: 12 }}>Layanan Direct-path &mdash; tanpa Strategy ID.</p>
            )}
            <div className="formRow">
              <div className="field">
                <label htmlFor="b-division">Divisi Tujuan</label>
                <select
                  id="b-division"
                  value={bDivision}
                  onChange={(e) => setBDivision(e.target.value)}
                >
                  {BRIEF_DIVISIONS.map((div) => (
                    <option key={div} value={div}>{briefDivisionLabel(div)}</option>
                  ))}
                </select>
              </div>
              {/* LSEB-28 — jalur Script vs Content Idea dibedakan SEJAK AWAL:
                  Script → antrean Content Guideline (Content Strategist);
                  Content Idea → antrean Content Idea (Social Media Officer). */}
              {bDivision === 'Creative' && (
                <div className="field">
                  <label htmlFor="b-jenis-creative">Jenis Kebutuhan Creative *</label>
                  <select id="b-jenis-creative" required value={bJenis} onChange={(e) => setBJenis(e.target.value)}>
                    <option value="">— pilih —</option>
                    {CREATIVE_NEED_TYPES.map((v) => (
                      <option key={v} value={v}>{CREATIVE_NEED_LABEL[v]}</option>
                    ))}
                  </select>
                  <span className="muted" style={{ fontSize: 12 }}>
                    {bJenis === 'script' && 'Masuk ke Content Strategist › Brief yang Belum Punya Content Guideline.'}
                    {bJenis === 'content_idea' && 'Masuk ke Social Media Officer › Brief yang Belum Punya Content Idea.'}
                  </span>
                </div>
              )}
              {/* K-1 (ketokan pemilik 2026-09-07): AM memilih DIVISI, bukan nama
                  staff. Field PIC-nya dihapus dari sini — tapi TIDAK dihapus
                  diam-diam. Field yang hilang tanpa penjelasan terbaca seperti
                  halaman yang rusak, dan AM yang mencarinya akan bertanya ke
                  lead divisi apakah Brief-nya belum lengkap. Aturan kerja #4:
                  ketiadaan yang diam tidak bisa dibedakan dari kerusakan — jadi
                  ketiadaan ini bersuara. */}
              <div className="field">
                <label>PIC divisi {briefDivisionLabel(bDivision)}</label>
                <span className="muted" style={{ fontSize: 12 }}>
                  Ditetapkan lead divisi {briefDivisionLabel(bDivision)} setelah Brief diterima, bukan di sini.
                  Anda memilih divisi tujuannya; pembagian ke orangnya wewenang lead divisi itu.
                </span>
              </div>
            </div>
            <div className="formRow">
              <div className="field">
                <label htmlFor="b-deliverable">Deliverable Type</label>
                <input id="b-deliverable" required value={bDeliverable} onChange={(e) => setBDeliverable(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="b-qty">Quantity / Target</label>
                <input id="b-qty" type="number" min="1" required value={bQty} onChange={(e) => setBQty(e.target.value)} />
              </div>
            </div>
            <div className="formRow">
              <div className="field">
                <label htmlFor="b-due">Due Date</label>
                <input id="b-due" type="date" required value={bDue} onChange={(e) => setBDue(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="b-priority">Prioritas</label>
                <select id="b-priority" value={bPriority} onChange={(e) => setBPriority(e.target.value)}>
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
            </div>
            <label className="row" style={{ gap: 8, fontSize: 13 }}>
              <input type="checkbox" checked={bRecurring} onChange={(e) => setBRecurring(e.target.checked)} />
              Brief berulang (recurring)
            </label>
            {bRecurring && (
              <div className="formRow">
                <div className="field">
                  <label htmlFor="b-freq">Frekuensi</label>
                  <input id="b-freq" required value={bFreq} onChange={(e) => setBFreq(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="b-count">Jumlah</label>
                  <input id="b-count" type="number" min="1" required value={bCount} onChange={(e) => setBCount(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="b-recur-end">Tanggal Berakhir</label>
                  <input id="b-recur-end" type="date" required value={bEnd} onChange={(e) => setBEnd(e.target.value)} />
                </div>
              </div>
            )}
            {/* A-req-1 (keluhan KOL #1) — jendela campaign + budget. Dulu ini
                cuma bisa dititipkan sebagai kalimat di "Instruksi", jadi ia
                tidak bisa diurutkan, dibandingkan, atau jadi sumber pengingat
                `m9.campaign.mendekati_akhir`. Sekarang kolom sungguhan (F-4).
                Opsional: divisi selain KOL/Ads sering tidak punya jendela. */}
            <div className="formRow">
              <div className="field">
                <label htmlFor="b-mulai">Mulai Campaign (opsional)</label>
                <input id="b-mulai" type="date" value={bMulai} onChange={(e) => setBMulai(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="b-akhir">Akhir Campaign (opsional)</label>
                <input id="b-akhir" type="date" value={bAkhir} onChange={(e) => setBAkhir(e.target.value)} />
                <span className="muted" style={{ fontSize: 12 }}>
                  Dipakai pengingat otomatis H-7 sebelum campaign berakhir.
                </span>
              </div>
            </div>
            <div className="field">
              <label htmlFor="b-budget">Budget Brief (Rp, opsional)</label>
              <input
                id="b-budget"
                type="number"
                min="0"
                step="0.01"
                value={bBudget}
                onChange={(e) => setBBudget(e.target.value)}
              />
            </div>
            {/* A-req-2 (ketokan K-3) — Brief Ads MENUNJUK Brief Creative
                sumbernya, dan picker aset di sisi Ads menyaring ke situ. Sisi
                bacanya sudah jalan; ini yang mengisi kolomnya. Hanya muncul
                untuk Brief Ads: divisi lain nol aset untuk disaring.
                Pilihannya diambil dari Brief yang SUDAH dimuat halaman ini —
                nol endpoint baru, nol N+1. Server-nya lebih longgar (satu
                klien, bukan satu Service), jadi pilihan di sini selalu sah. */}
            {bDivision === 'Ads' && (
              <div className="field">
                <label htmlFor="b-sumber">Brief Creative sumber aset (opsional)</label>
                <select id="b-sumber" value={bSumber} onChange={(e) => setBSumber(e.target.value)}>
                  <option value="">— seluruh aset klien yang sudah Approved —</option>
                  {(briefs ?? [])
                    .filter((b) => b.assigned_division === 'Creative')
                    .map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.id} · {b.title}
                      </option>
                    ))}
                </select>
                <span className="muted" style={{ fontSize: 12 }}>
                  Kosongkan kalau iklan ini boleh memakai aset mana pun milik klien.
                </span>
              </div>
            )}
            <div className="field">
              <label htmlFor="b-instructions">Instruksi (opsional)</label>
              <textarea id="b-instructions" value={bInstructions} onChange={(e) => setBInstructions(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="b-refs">Referensi / Lampiran (link, opsional)</label>
              <input
                id="b-refs"
                placeholder="https://drive.google.com/..."
                value={bRefs}
                onChange={(e) => setBRefs(e.target.value)}
              />
            </div>
            {planGated && (
              <label className="row" style={{ gap: 8, fontSize: 13 }}>
                <input type="checkbox" checked={bAddendum} onChange={(e) => setBAddendum(e.target.checked)} />
                Ini penambahan di luar outline Plan (addendum)
              </label>
            )}
            <div>
              <button
                type="submit"
                className="btn btnPrimary"
                disabled={bSubmitting || (planGated && !approvedStrategy)}
              >
                {bSubmitting ? 'Membuat...' : 'Buat Brief'}
              </button>
            </div>
          </form>
          )}
        </section>
      )}

      <section className="card">
        <div className="cardHeader">
          <h2>Daftar Brief</h2>
        </div>
        {briefs.length === 0 ? (
          <div className="emptyState">Belum ada Brief untuk layanan ini.</div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Brief ID</th>
                  <th>Judul</th>
                  <th>Divisi</th>
                  <th>Deliverable</th>
                  <th>Due</th>
                  <th>Prioritas</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {briefs.map((b) => (
                  <tr key={b.id}>
                    <td>
                      <Link href={`/account/briefs/${b.id}`}>{b.id}</Link>
                    </td>
                    <td>{b.title}</td>
                    <td>
                      {briefDivisionLabel(b.assigned_division)}
                      {b.assigned_division === 'Creative' && (
                        <div className="muted" style={{ fontSize: 11 }}>
                          {creativeNeedLabel(b.creative_need_type, b.assigned_division)}
                        </div>
                      )}
                    </td>
                    <td>{b.deliverable_type}</td>
                    <td>{b.due_date || '—'}</td>
                    <td>{b.priority}</td>
                    <td><StatusBadge status={briefDisplayStatus(b)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
