'use client';

import { use, useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { errorMessage, isForbidden } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { canApproveClosureUi, canEditClientProfile, isAccountLead, isAccountStaff } from '@/lib/account';
import RincianOrderMsdpsPanel from '@/components/bridge/RincianOrderMsdpsPanel';
import {
  PRASYARAT_LABELS,
  VERDICT_LABELS,
  createInterview,
  formatDurasiMenit,
  interviewStatusTone,
  listInterviewsByClient,
  risetAwalStatusTone,
  verdictTone,
  type InterviewListRow,
} from '@/lib/interview';
import {
  EDITABLE_FIELDS,
  PAYMENT_INTENT_OPTIONS,
  PAYMENT_STATUS_MENUNGGU_VERIFIKASI,
  PLATFORM_OPTIONS,
  TAHAP_OPTIONS,
  addPlatform,
  editClient,
  canAttachContract,
  getClient,
  requestHoldService,
  approveHoldService,
  rejectHoldService,
  requestServiceClosure,
  approveServiceClosure,
  rejectServiceClosure,
  requestVoidService,
  approveVoidService,
  rejectVoidService,
  picLabel,
  resumeService,
  salesPicLabel,
  setPaymentIntent,
  setShopId,
  setTahapFokus,
  updatePlatform,
  voidService,
  type Client,
  type FieldChange,
} from '@/lib/clients';
import StatusBadge from '@/components/StatusBadge';
import {
  createMilestone,
  listMilestones,
  transitionMilestone,
  MILESTONE_UPCOMING,
  MILESTONE_DONE,
  MILESTONE_CANCELLED,
  type Milestone,
} from '@/lib/milestone';
import { getBoard, UNIVERSAL_COLUMNS, type Card } from '@/lib/board';
import BoardCard from '../../board/BoardCard';
import RenewalPanel from '@/components/clients/RenewalPanel';
import { attachContract } from '@/lib/finance';
import ContractSection from '@/components/clients/ContractSection';
import PaymentHistoryPanel from '@/components/clients/PaymentHistoryPanel';
import { canManageContractWindow } from '@/lib/contract';
import ClientActivityLogPanel from '@/components/ClientActivityLogPanel';
import KontrakPanel from '@/components/kontrak/KontrakPanel';
import {
  SERVICE_REFUNDED,
  STATUS_RFD_DISETUJUI,
  STATUS_RFD_MENUNGGU,
  bisaDirefund,
  labelTombolRefund,
  listClientRefunds,
  requestRefund,
  type RefundRequest,
} from '@/lib/refund';

const VOIDED_STATUS = '[Cancelled — Service Voided]';
const ON_HOLD_STATUS = '[On Hold]';
const HOLD_REQUESTED_STATUS = '[Hold Requested]';
const IN_EXECUTION_STATUS = '[In Execution]';
const CLOSURE_REQUESTED_STATUS = '[Closure Requested]';
const VOID_REQUESTED_STATUS = '[Void Requested]';
const DONE_STATUS = 'Done';
const REFUNDED_STATUS = SERVICE_REFUNDED;
/** Banner persetujuan refund tampil selama 7 hari sejak Finance memutus. */
const BANNER_REFUND_MS = 7 * 24 * 3600 * 1000;
/** Tombol Refund — outline amber (mockup Yulianti 2026-12-06). */
const REFUND_BUTTON_STYLE = { background: '#fff', color: '#b45309', border: '1px solid #f59e0b' } as const;

// Void Service two-step (T-2d, docs/DECISIONS.md 2026-09-28 "VOID-DUA-LANGKAH
// DIPUTUS") origins. The THREE pre-execution states are explicitly OUT OF
// SCOPE and keep the old instant-void button/handler untouched.
const PRE_EXECUTION_STATUSES = new Set([
  '[Awaiting Onboarding]',
  '[Strategy Approved]',
  '[Briefed]',
]);

function formatDate(value: string | null | undefined) {
  if (!value) return '—';
  return new Date(value).toLocaleString('id-ID');
}

export default function ClientDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const { role, employee, divisiCakupan } = useAuth();
  // The Service hub (§4/§5) is an Account-division page — `account.getService`
  // admits the owning AM, Account lead, OD and Director. Sales/Finance read this
  // client record too, and a link that 403s for them is worse than no link.
  const canOpenServiceHub =
    isAccountStaff(role) || isAccountLead(role) || !!role?.od || !!role?.director;
  // "Kelola Klien" (Interview) is a write action: only the assigned AM, an
  // Account lead, or a Director may open an interview (mirrors canWriteInterview).
  const canManageInterview = isAccountStaff(role) || isAccountLead(role) || !!role?.director;
  // Sales PIC klien (yang closing) membaca LOG Riset & Interview read-only
  // (keputusan 2026-11-27 `sales-pic-delivery-klien-baca`). Server menegakkan
  // ikatan Sales PIC; Sales lain mendapat 403 dan seksinya disembunyikan. ID sesi
  // tidak ditautkan: rekaman interview penuh tetap internal Account.
  const isSalesViewer = !canManageInterview && role?.division === 'Sales';
  const [interviewLogTerlarang, setInterviewLogTerlarang] = useState(false);
  const showInterviewLog = canManageInterview || (isSalesViewer && !interviewLogTerlarang);

  const [creatingInterview, setCreatingInterview] = useState(false);
  const [interviewError, setInterviewError] = useState<string | null>(null);
  // The client's interview log — so a saved interview can be reopened instead of
  // only ever created anew (which would duplicate it). Account-scope read.
  const [interviews, setInterviews] = useState<InterviewListRow[]>([]);
  const [interviewsError, setInterviewsError] = useState<string | null>(null);

  const [client, setClient] = useState<Client | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Void Service
  const [voidPendingId, setVoidPendingId] = useState<string | null>(null);
  const [voidError, setVoidError] = useState<string | null>(null);
  const [voidMessage, setVoidMessage] = useState<string | null>(null);

  // Hold Service two-step (T-2b / RM-2). AM (owner) / lead / Director may REQUEST;
  // Head of Account (lead) / Director APPROVE / REJECT / RESUME. Server is final
  // (owner check for a requesting staff AM happens there).
  const canRequestHold = isAccountStaff(role) || isAccountLead(role) || !!role?.director;
  const canApproveHold = isAccountLead(role) || !!role?.director;
  const [holdPendingId, setHoldPendingId] = useState<string | null>(null);

  // Close Service two-step (O75). AM (owner) / lead / Director may REQUEST;
  // SPV Account / Director approves/rejects (2026-12-29; was Director only).
  const canRequestClosure = isAccountStaff(role) || isAccountLead(role) || !!role?.director;
  const canApproveClosure = canApproveClosureUi(role, divisiCakupan);
  const [closurePendingId, setClosurePendingId] = useState<string | null>(null);

  // Void Service two-step (T-2d, docs/DECISIONS.md 2026-09-28). Owning AM /
  // lead / Director may REQUEST (mirrors canRequestHold); Head of Account
  // (Account Lead) / Director APPROVE / REJECT (mirrors canApproveHold — same
  // gate `canVoidService` used server-side for the untouched instant path
  // below, so it also gates that old button now).
  const canRequestVoid = isAccountStaff(role) || isAccountLead(role) || !!role?.director;
  const canApproveVoid = isAccountLead(role) || !!role?.director;
  const [voidTwoStepPendingId, setVoidTwoStepPendingId] = useState<string | null>(null);

  // Refund layanan (keputusan 2026-12-11 `refund-layanan`). Pengaju = AM
  // pemilik (AM/CRO) / Account lead / Director — cermin `refund.canRequestRefund`
  // (server memeriksa kepemilikan). Pengajuan masuk ke Antrean Refund Finance.
  const canRequestRefund = isAccountStaff(role) || isAccountLead(role) || !!role?.director;
  const [refundPendingId, setRefundPendingId] = useState<string | null>(null);
  const [refunds, setRefunds] = useState<RefundRequest[]>([]);
  const refundMenunggu = new Map(
    refunds.filter((r) => r.status === STATUS_RFD_MENUNGGU).map((r) => [r.service_id, r] as const),
  );
  // Dihitung saat memuat (bukan saat render — `Date.now` tidak murni).
  const [refundBaruDisetujui, setRefundBaruDisetujui] = useState<RefundRequest[]>([]);

  // Payment Intent
  const [intentChoice, setIntentChoice] = useState<string>('');
  const [intentSubmitting, setIntentSubmitting] = useState(false);
  const [intentError, setIntentError] = useState<string | null>(null);
  const [intentMessage, setIntentMessage] = useState<string | null>(null);

  // Link Kontrak SPK/MoU — input SALES (2026-11-12). Wajib di Closing Form; di
  // sini untuk melengkapi transaksi yang masih Belum SPK (lahir sebelum aturan
  // itu, atau lewat renewal) atau mengganti link yang salah.
  const [contractLink, setContractLink] = useState('');
  const [contractSubmitting, setContractSubmitting] = useState(false);
  const [contractError, setContractError] = useState<string | null>(null);
  const [contractMessage, setContractMessage] = useState<string | null>(null);

  // Koreksi field
  const [correctionField, setCorrectionField] = useState<string>(EDITABLE_FIELDS[0].field);
  const [correctionValue, setCorrectionValue] = useState('');
  const [correctionSubmitting, setCorrectionSubmitting] = useState(false);
  const [correctionError, setCorrectionError] = useState<string | null>(null);
  const [correctionResult, setCorrectionResult] = useState<FieldChange[] | null>(null);

  // Platform List (M4-OA-2) — add a platform, or deactivate one (removal from
  // the list without deleting history). Account Lead / OD / Director only —
  // canEditClientProfile mirrors domain client.canEditProfile.
  const canEditPlatforms = canEditClientProfile(role);
  const [platformName, setPlatformName] = useState<string>(PLATFORM_OPTIONS[0]);
  const [platformStoreLink, setPlatformStoreLink] = useState('');
  const [platformManagedSince, setPlatformManagedSince] = useState('');
  const [platformSubmitting, setPlatformSubmitting] = useState(false);
  const [platformError, setPlatformError] = useState<string | null>(null);
  const [platformDeactivatingId, setPlatformDeactivatingId] = useState<number | null>(null);

  // Shop ID (PX-M2a) — wider gate than canEditPlatforms: the client's owning
  // AM may fill this even without profile-edit rights (productexchange.
  // canIsiShopId). The FE cannot know THIS client's specific assigned AM
  // without another read, so — same approximation the page already uses for
  // "Kelola Klien"/Hold above — it offers the control to any Account staff,
  // Account lead, or Director, and lets the server enforce real ownership.
  const canIsiShopId = isAccountStaff(role) || isAccountLead(role) || !!role?.director;
  const [shopIdDraft, setShopIdDraft] = useState<Record<number, string>>({});
  const [shopIdSavingId, setShopIdSavingId] = useState<number | null>(null);
  const [shopIdError, setShopIdError] = useState<string | null>(null);

  // Tahap Fokus (R3) — relocated from the retired M14 ReportPanel (Gelombang G);
  // PDT's own Tahap section reads client_platforms.tahap_fokus. Gate mirrors
  // canEditPlatforms since this is part of the platform row, not report content.
  const [tahapSavingId, setTahapSavingId] = useState<number | null>(null);
  const [tahapError, setTahapError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await getClient(id);
      setClient(res.client);
      if (res.client.payment_intent) {
        setIntentChoice(res.client.payment_intent);
      }
    } catch (err) {
      setLoadError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  // The interview log is Account-scope; a Sales/Finance viewer of this record is
  // denied (403). Load it separately so that denial never blanks the whole page —
  // the log simply stays empty for roles that may not read it.
  const loadInterviews = useCallback(async () => {
    if (!canManageInterview && !isSalesViewer) return;
    setInterviewsError(null);
    try {
      const res = await listInterviewsByClient(id);
      setInterviews(res.data);
    } catch (err) {
      if (isSalesViewer && isForbidden(err)) {
        setInterviewLogTerlarang(true);
        return;
      }
      setInterviewsError(errorMessage(err));
    }
  }, [id, canManageInterview, isSalesViewer]);

  // Pengajuan refund klien ini — badge "Menunggu Verifikasi Finance" + banner
  // persetujuan. Panel sekunder: 403 (peran tanpa akses Payment History klien
  // ini) atau galat lain tidak boleh mengosongkan halaman.
  const loadRefunds = useCallback(async () => {
    try {
      const res = await listClientRefunds(id);
      setRefunds(res.data);
      const sekarang = Date.now();
      setRefundBaruDisetujui(res.data.filter(
        (r) => r.status === STATUS_RFD_DISETUJUI && r.decided_at !== null &&
          sekarang - new Date(r.decided_at).getTime() < BANNER_REFUND_MS,
      ));
    } catch {
      setRefunds([]);
      setRefundBaruDisetujui([]);
    }
  }, [id]);

  useEffect(() => {
    load();
    loadInterviews();
    loadRefunds();
  }, [load, loadInterviews, loadRefunds]);

  async function handleRefund(serviceId: string, serviceName: string, harga: string, status: string) {
    const label = labelTombolRefund(status);
    const alasan = window.prompt(
      `${label} — ${serviceId} · ${serviceName} · ${harga}\n\nAlasan refund (wajib):`,
    );
    if (alasan === null) return;
    if (alasan.trim() === '') {
      setVoidError('[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]');
      return;
    }
    const nilai = window.prompt(
      `Nilai refund yang diajukan (Rp, angka saja). Kosongkan = nilai layanan (${harga}). ` +
        'Tidak boleh melebihi nominal yang sudah terverifikasi dibayar.',
      '',
    );
    if (nilai === null) return;
    setVoidError(null);
    setVoidMessage(null);
    setRefundPendingId(serviceId);
    try {
      const res = await requestRefund(serviceId, alasan.trim(), nilai.replace(/[^0-9]/g, ''));
      setVoidMessage(
        `Refund ${res.id} untuk ${serviceId} diajukan — menunggu verifikasi Finance (Antrean Refund).`,
      );
      await Promise.all([load(), loadRefunds()]);
    } catch (err) {
      setVoidError(errorMessage(err));
    } finally {
      setRefundPendingId(null);
    }
  }

  async function handleVoid(serviceId: string, serviceName: string) {
    const reason = window.prompt(
      `Alasan void service "${serviceName}" (wajib diisi — Brief non-Approved akan ikut dibatalkan):`,
    );
    if (reason === null) return; // dibatalkan pengguna
    if (reason.trim() === '') {
      setVoidError('[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]');
      return;
    }
    setVoidError(null);
    setVoidMessage(null);
    setVoidPendingId(serviceId);
    try {
      const res = await voidService(serviceId, reason.trim());
      setVoidMessage(
        `Service berhasil di-void. Brief dibatalkan: ${res.voided_briefs.length}, brief Approved dipertahankan: ${res.skipped_approved_briefs.length}.`,
      );
      await load();
    } catch (err) {
      setVoidError(errorMessage(err));
    } finally {
      setVoidPendingId(null);
    }
  }

  async function runHold(serviceId: string, fn: () => Promise<unknown>, ok: string) {
    setVoidError(null);
    setVoidMessage(null);
    setHoldPendingId(serviceId);
    try {
      await fn();
      setVoidMessage(ok);
      await load();
    } catch (err) {
      setVoidError(errorMessage(err));
    } finally {
      setHoldPendingId(null);
    }
  }

  async function handleRequestHold(serviceId: string, serviceName: string) {
    const reason = window.prompt(`Alasan ajukan hold service "${serviceName}"? (wajib)`);
    if (reason === null) return; // cancelled
    if (reason.trim() === '') {
      setVoidError('[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]');
      return;
    }
    await runHold(serviceId, () => requestHoldService(serviceId, reason), `Pengajuan hold "${serviceName}" dikirim — menunggu ACC Head of Account.`);
  }

  async function handleApproveHold(serviceId: string, serviceName: string) {
    if (!window.confirm(`Setujui pengajuan hold service "${serviceName}"?`)) return;
    await runHold(serviceId, () => approveHoldService(serviceId), `Hold "${serviceName}" disetujui (On Hold).`);
  }

  async function handleRejectHold(serviceId: string, serviceName: string) {
    const reason = window.prompt(`Alasan tolak hold "${serviceName}"? (opsional)`);
    if (reason === null) return; // cancelled
    await runHold(serviceId, () => rejectHoldService(serviceId, reason), `Pengajuan hold "${serviceName}" ditolak (kembali In Execution).`);
  }

  async function handleResume(serviceId: string, serviceName: string) {
    if (!window.confirm(`Lanjutkan (resume) service "${serviceName}" dari On Hold?`)) return;
    await runHold(serviceId, () => resumeService(serviceId), `Service "${serviceName}" dilanjutkan (In Execution).`);
  }

  async function runClosure(serviceId: string, fn: () => Promise<unknown>, ok: string) {
    setVoidError(null);
    setVoidMessage(null);
    setClosurePendingId(serviceId);
    try {
      await fn();
      setVoidMessage(ok);
      await load();
    } catch (err) {
      setVoidError(errorMessage(err));
    } finally {
      setClosurePendingId(null);
    }
  }

  async function handleRequestClosure(serviceId: string, serviceName: string) {
    const reason = window.prompt(`Alasan ajukan selesai service "${serviceName}"? (wajib)`);
    if (reason === null) return; // cancelled
    if (reason.trim() === '') {
      setVoidError('[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]');
      return;
    }
    await runClosure(serviceId, () => requestServiceClosure(serviceId, reason), `Pengajuan selesai "${serviceName}" dikirim — menunggu ACC SPV Account.`);
  }

  async function handleApproveClosure(serviceId: string, serviceName: string) {
    if (!window.confirm(`Setujui penutupan service "${serviceName}"? Service berhenti di Done — tidak bisa dibuka lagi.`)) return;
    await runClosure(serviceId, () => approveServiceClosure(serviceId), `Service "${serviceName}" ditutup (Done).`);
  }

  async function handleRejectClosure(serviceId: string, serviceName: string) {
    const reason = window.prompt(`Alasan tolak penutupan "${serviceName}"? (opsional)`);
    if (reason === null) return; // cancelled
    await runClosure(serviceId, () => rejectServiceClosure(serviceId, reason), `Pengajuan penutupan "${serviceName}" ditolak (kembali In Execution).`);
  }

  async function runVoidTwoStep(serviceId: string, fn: () => Promise<unknown>, ok: string) {
    setVoidError(null);
    setVoidMessage(null);
    setVoidTwoStepPendingId(serviceId);
    try {
      await fn();
      setVoidMessage(ok);
      await load();
    } catch (err) {
      setVoidError(errorMessage(err));
    } finally {
      setVoidTwoStepPendingId(null);
    }
  }

  async function handleRequestVoid(serviceId: string, serviceName: string) {
    const reason = window.prompt(
      `Alasan ajukan void service "${serviceName}"? (wajib — Brief non-Approved akan ikut dibatalkan bila disetujui)`,
    );
    if (reason === null) return; // cancelled
    if (reason.trim() === '') {
      setVoidError('[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]');
      return;
    }
    await runVoidTwoStep(
      serviceId,
      () => requestVoidService(serviceId, reason.trim()),
      `Pengajuan void "${serviceName}" dikirim — menunggu ACC Head of Account.`,
    );
  }

  async function handleApproveVoid(serviceId: string, serviceName: string) {
    if (!window.confirm(`Setujui void service "${serviceName}"? Brief non-Approved ikut dibatalkan.`)) return;
    setVoidError(null);
    setVoidMessage(null);
    setVoidTwoStepPendingId(serviceId);
    try {
      const res = await approveVoidService(serviceId);
      setVoidMessage(
        `Service "${serviceName}" berhasil di-void. Brief dibatalkan: ${res.voided_briefs.length}, brief Approved dipertahankan: ${res.skipped_approved_briefs.length}.`,
      );
      await load();
    } catch (err) {
      setVoidError(errorMessage(err));
    } finally {
      setVoidTwoStepPendingId(null);
    }
  }

  async function handleRejectVoid(serviceId: string, serviceName: string) {
    const reason = window.prompt(`Alasan tolak void "${serviceName}"? (opsional)`);
    if (reason === null) return; // cancelled
    await runVoidTwoStep(
      serviceId,
      () => rejectVoidService(serviceId, reason),
      `Pengajuan void "${serviceName}" ditolak (kembali ke status semula).`,
    );
  }

  async function handleSaveContract(e: FormEvent) {
    e.preventDefault();
    if (!client?.transaction_id) return;
    setContractError(null);
    setContractMessage(null);
    setContractSubmitting(true);
    try {
      await attachContract(client.transaction_id, contractLink.trim());
      const res = await getClient(id);
      setClient(res.client);
      setContractLink('');
      setContractMessage('Link kontrak berhasil disimpan.');
    } catch (err) {
      setContractError(errorMessage(err));
    } finally {
      setContractSubmitting(false);
    }
  }

  async function handleSetIntent(e: FormEvent) {
    e.preventDefault();
    setIntentError(null);
    setIntentMessage(null);
    if (!intentChoice) return;
    setIntentSubmitting(true);
    try {
      const res = await setPaymentIntent(id, intentChoice);
      setClient(res.client);
      setIntentMessage('Skema pembayaran berhasil disimpan.');
    } catch (err) {
      setIntentError(errorMessage(err));
    } finally {
      setIntentSubmitting(false);
    }
  }

  async function handleCorrection(e: FormEvent) {
    e.preventDefault();
    setCorrectionError(null);
    setCorrectionResult(null);
    setCorrectionSubmitting(true);
    try {
      const res = await editClient(id, { [correctionField]: correctionValue });
      setCorrectionResult(res.changes);
      setCorrectionValue('');
      await load();
    } catch (err) {
      setCorrectionError(errorMessage(err));
    } finally {
      setCorrectionSubmitting(false);
    }
  }

  async function handleAddPlatform(e: FormEvent) {
    e.preventDefault();
    setPlatformError(null);
    setPlatformSubmitting(true);
    try {
      await addPlatform(id, {
        platform: platformName,
        store_link: platformStoreLink.trim() || undefined,
        managed_since: platformManagedSince || undefined,
      });
      setPlatformStoreLink('');
      setPlatformManagedSince('');
      await load();
    } catch (err) {
      setPlatformError(errorMessage(err));
    } finally {
      setPlatformSubmitting(false);
    }
  }

  async function handleSetShopId(platformId: number) {
    const nilai = shopIdDraft[platformId] ?? '';
    setShopIdError(null);
    setShopIdSavingId(platformId);
    try {
      await setShopId(id, platformId, nilai);
      await load();
      setShopIdDraft((m) => {
        const next = { ...m };
        delete next[platformId];
        return next;
      });
    } catch (err) {
      setShopIdError(errorMessage(err));
    } finally {
      setShopIdSavingId(null);
    }
  }

  async function handleSetTahapFokus(platformId: number, tahap: string) {
    setTahapError(null);
    setTahapSavingId(platformId);
    try {
      await setTahapFokus(id, platformId, tahap);
      await load();
    } catch (err) {
      setTahapError(errorMessage(err));
    } finally {
      setTahapSavingId(null);
    }
  }

  async function handleDeactivatePlatform(platformId: number, platformLabel: string) {
    if (!window.confirm(`Nonaktifkan platform "${platformLabel}"? Baris tetap ada (riwayat), hanya dihapus dari daftar aktif.`)) {
      return;
    }
    setPlatformError(null);
    setPlatformDeactivatingId(platformId);
    try {
      await updatePlatform(id, platformId, { active: false });
      await load();
    } catch (err) {
      setPlatformError(errorMessage(err));
    } finally {
      setPlatformDeactivatingId(null);
    }
  }

  async function handleOpenInterview() {
    // Opening Kelola Klien STARTS riset awal (langkah 1) — the server stamps the
    // clock. The call resumes an already-open session rather than starting a
    // second one, so coming back here does not reset that clock.
    if (!window.confirm('Mulai Riset & Interview untuk klien ini? Riset awal mulai terhitung sejak sekarang.')) {
      return;
    }
    setInterviewError(null);
    setCreatingInterview(true);
    try {
      const detail = await createInterview({ client_id: id });
      router.push(`/account/interview/${detail.interview.id}`);
    } catch (err) {
      setInterviewError(errorMessage(err));
      setCreatingInterview(false);
    }
  }

  if (loading) return <div className="pageLoading">Memuat...</div>;

  if (loadError || !client) {
    return (
      <div className="stack">
        <Link href="/clients" className="muted">&larr; Kembali ke Klien</Link>
        <div className="alert alertError" role="alert">{loadError ?? 'Klien tidak ditemukan.'}</div>
      </div>
    );
  }

  const allocationTotalPct = client.sales_allocation.reduce((sum, a) => sum + a.basis_points, 0) / 100;

  // Payment Intent locks the moment the linked transaction's first
  // verification lands (payment_status moves off Menunggu Verifikasi) —
  // mirrors client.setPaymentIntent's own IntentLockedError, so the form is
  // never shown for a save the server would reject anyway.
  const paymentIntentLocked =
    client.payment_status !== '' && client.payment_status !== PAYMENT_STATUS_MENUNGGU_VERIFIKASI;

  return (
    <div className="stack">
      <div>
        <Link href="/clients" className="muted">&larr; Kembali ke Klien</Link>
      </div>

      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1>{client.toko}</h1>
          <p className="muted">{client.id}</p>
        </div>
        {client.released_to_account_at ? (
          <span className="badge badge-green">Released</span>
        ) : (
          <span className="badge badge-amber">Menunggu Finance</span>
        )}
      </div>

      {/* M11 Unified Board, folded into the Client Record (DECISIONS 2026-08-14).
          Placed high so this page reads project-first: one client → its full
          cross-division board plus the M4 record below. Self-fetching so a board
          error never blanks the record. */}
      <ClientBoardSection clientId={id} />

      <section className="card">
        <div className="cardHeader">
          <h2>Identitas &amp; Baseline</h2>
        </div>
        <div className="grid2">
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Nama PIC</div>
            <div>{client.nama_pic || '—'}</div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Toko</div>
            <div>{client.toko || '—'}</div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Kota</div>
            <div>{client.kota || '—'}</div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Link Toko</div>
            <div>{client.link_toko || '—'}</div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>
              Link Riset Awal &middot; <span title="Diisi AM/CRO saat Submit riset awal">AM/CRO</span>
            </div>
            <div>
              {client.link_riset_awal ? (
                <a href={client.link_riset_awal} target="_blank" rel="noopener noreferrer">
                  Buka Riset Awal
                </a>
              ) : (
                '—'
              )}
            </div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Kategori</div>
            <div>{client.kategori || '—'}</div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>GMV Baseline &middot; <span title="Koreksi: OD atau Director">🔒 OD/Director</span></div>
            <div>{client.gmv_baseline}</div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Target GMV &middot; <span title="Koreksi: Account atau Director">🔒 Account</span></div>
            <div>{client.target_gmv}</div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Marketing Budget &middot; <span title="Koreksi: Account atau Director">🔒 Account</span></div>
            <div>{client.marketing_budget ?? '—'}</div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Total Sales &middot; <span title="Auto-calculated, tidak dapat diubah">🔒 read-only</span></div>
            <div>{client.total_sales}</div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Sales PIC &middot; <span title="Koreksi: Sales Lead atau Director">🔒 Sales Lead</span></div>
            <div title={client.sales_pic_id || undefined}>{salesPicLabel(client)}</div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Commission &amp; Payment PIC &middot; <span title="Koreksi: Sales Lead atau Director">🔒 Sales Lead</span></div>
            <div title={client.commission_payment_pic_id || undefined}>
              {picLabel(client.commission_payment_pic_id, client.commission_payment_pic_nama)}
            </div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Transaction ID</div>
            <div>
              {client.transaction_id ? (
                <Link href={`/finance/transactions/${client.transaction_id}`}>{client.transaction_id}</Link>
              ) : (
                '—'
              )}
            </div>
          </div>
          {client.transaction_id && (
            <div>
              <div className="muted" style={{ fontSize: 12 }}>Link Kontrak SPK/MoU &middot; <span title="Diisi Sales">Sales</span></div>
              <div>
                {client.belum_spk || !client.contract_attachment ? (
                  <span className="badge badge-amber">Belum SPK</span>
                ) : (
                  <a href={client.contract_attachment} target="_blank" rel="noreferrer">Lihat Kontrak</a>
                )}
              </div>
            </div>
          )}
          <div style={{ gridColumn: '1 / -1' }}>
            <div className="muted" style={{ fontSize: 12 }}>
              Catatan Closing &middot; <span title="Diisi Sales saat Closing">Sales</span>
            </div>
            <div style={{ whiteSpace: 'pre-wrap' }}>{client.catatan_closing?.trim() || '—'}</div>
          </div>
        </div>

        {client.transaction_id && canAttachContract(role, employee?.employee_id, client) && (
          <form className="form" onSubmit={handleSaveContract} style={{ marginTop: 16 }}>
            {contractError && <div className="alert alertError" role="alert">{contractError}</div>}
            {contractMessage && <div className="alert alertSuccess" role="status">{contractMessage}</div>}
            <div className="field">
              <label htmlFor="client-contract-link">
                {client.belum_spk ? 'Lengkapi Link Kontrak SPK/MoU' : 'Ganti Link Kontrak SPK/MoU'}
              </label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  id="client-contract-link"
                  type="url"
                  required
                  maxLength={255}
                  placeholder="https://..."
                  value={contractLink}
                  onChange={(e) => setContractLink(e.target.value)}
                  style={{ flex: 1 }}
                />
                <button type="submit" className="btn" disabled={contractSubmitting || contractLink.trim() === ''}>
                  {contractSubmitting ? 'Menyimpan...' : 'Simpan Link Kontrak'}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Payment History (Yulianti 2026-11-25) menggantikan panel "Payment
            Intent": skema lama kini tampil per transaksi di kolom Rujukan. Form
            ubah skema tetap tersedia (dilipat) selama transaksi awal belum
            diverifikasi Finance — endpoint & aturannya tidak berubah. */}
        <PaymentHistoryPanel clientId={id} role={role} employeeId={employee?.employee_id} />
        {!paymentIntentLocked && (
          <details style={{ marginTop: 12 }}>
            <summary className="muted" style={{ fontSize: 13, cursor: 'pointer' }}>
              Ubah skema pembayaran transaksi awal (sebelum diverifikasi Finance)
            </summary>
            <form className="form" onSubmit={handleSetIntent} style={{ marginTop: 8 }}>
              {intentError && <div className="alert alertError" role="alert">{intentError}</div>}
              {intentMessage && <div className="alert alertSuccess" role="status">{intentMessage}</div>}
              <p className="muted" style={{ fontSize: 13, margin: 0 }}>
                Skema saat ini:{' '}
                {client.payment_intent ? <span className="badge badge-blue">{client.payment_intent}</span> : '—'}
              </p>
              <div className="stack" style={{ gap: 6 }}>
                {PAYMENT_INTENT_OPTIONS.map((opt) => (
                  <label key={opt} className="row" style={{ gap: 8, fontSize: 13 }}>
                    <input
                      type="radio"
                      name="payment_intent"
                      value={opt}
                      checked={intentChoice === opt}
                      onChange={() => setIntentChoice(opt)}
                    />
                    {opt}
                  </label>
                ))}
              </div>
              <div>
                <button type="submit" className="btn btnPrimary" disabled={intentSubmitting || !intentChoice}>
                  {intentSubmitting ? 'Menyimpan...' : 'Simpan Skema'}
                </button>
              </div>
            </form>
          </details>
        )}
      </section>

      {/* Draft Kontrak (SPK) Otomatis (2026-12-15) — AM klien hanya melihat draft Final. */}
      <KontrakPanel clientId={id} />

      <section className="card">
        <div className="cardHeader">
          <h2>Platform</h2>
        </div>
        {platformError && <div className="alert alertError" role="alert">{platformError}</div>}
        {shopIdError && <div className="alert alertError" role="alert">{shopIdError}</div>}
        {tahapError && <div className="alert alertError" role="alert">{tahapError}</div>}
        <div className="alert alertInfo" style={{ fontSize: 13 }}>
          <strong>Shop ID (isi hanya bila agency plan TAP/SAP sudah dibuat)</strong> — mengisinya
          adalah pernyataan bahwa toko ini boleh diproses Product Exchange (MCN MEA). Kosongkan
          untuk toko yang belum ikut program ini.
        </div>
        {client.platforms.some((p) => p.platform.includes(',')) && (
          <div className="alert alertInfo" style={{ fontSize: 13 }}>
            Baris platform di bawah berisi lebih dari satu nama (mis. &ldquo;TikTok Shop, Shopee&rdquo;) —
            peninggalan sebelum closing menyimpan satu baris per platform (M4-OA-2). Baseline &amp; laporan per
            platform butuh baris terpisah: tambahkan tiap platform di bawah, lalu nonaktifkan baris gabungan lama.
          </div>
        )}
        {client.platforms.length === 0 ? (
          <div className="emptyState">Belum ada platform.</div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Platform</th>
                  <th>Link Toko</th>
                  <th>Dikelola Sejak</th>
                  <th>Aktif</th>
                  <th>Shop ID (Product Exchange)</th>
                  <th>Tahap Fokus</th>
                  {canEditPlatforms && <th></th>}
                </tr>
              </thead>
              <tbody>
                {client.platforms.map((p, idx) => (
                  <tr key={`${p.platform}-${idx}`}>
                    <td>{p.platform}</td>
                    <td>{p.store_link || '—'}</td>
                    <td>{formatDate(p.managed_since)}</td>
                    <td>{p.active ? 'Aktif' : 'Nonaktif'}</td>
                    <td>
                      {canIsiShopId ? (
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                          <input
                            aria-label={`Shop ID ${p.platform}`}
                            value={shopIdDraft[p.client_platform_id] ?? p.shop_id ?? ''}
                            disabled={shopIdSavingId === p.client_platform_id}
                            onChange={(e) =>
                              setShopIdDraft((m) => ({ ...m, [p.client_platform_id]: e.target.value }))
                            }
                            style={{ width: 160 }}
                          />
                          <button
                            type="button"
                            className="btn btnGhost btnSm"
                            disabled={shopIdSavingId === p.client_platform_id}
                            onClick={() => handleSetShopId(p.client_platform_id)}
                          >
                            {shopIdSavingId === p.client_platform_id ? 'Menyimpan...' : 'Simpan'}
                          </button>
                        </div>
                      ) : (
                        p.shop_id || '—'
                      )}
                    </td>
                    <td>
                      {canEditPlatforms ? (
                        <select
                          aria-label={`Tahap Fokus ${p.platform}`}
                          value={p.tahap_fokus ?? ''}
                          disabled={tahapSavingId === p.client_platform_id}
                          onChange={(e) => handleSetTahapFokus(p.client_platform_id, e.target.value)}
                        >
                          {TAHAP_OPTIONS.map((o) => (
                            <option key={o.value} value={o.value}>{o.label}</option>
                          ))}
                        </select>
                      ) : (
                        TAHAP_OPTIONS.find((o) => o.value === (p.tahap_fokus ?? ''))?.label ?? '—'
                      )}
                    </td>
                    {canEditPlatforms && (
                      <td>
                        {p.active && (
                          <button
                            type="button"
                            className="btn btnGhost btnSm"
                            disabled={platformDeactivatingId === p.client_platform_id}
                            onClick={() => handleDeactivatePlatform(p.client_platform_id, p.platform)}
                          >
                            {platformDeactivatingId === p.client_platform_id ? 'Menonaktifkan...' : 'Nonaktifkan'}
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {canEditPlatforms && (
          <form className="form" onSubmit={handleAddPlatform} style={{ marginTop: 12 }}>
            <div className="formRow">
              <div className="field">
                <label htmlFor="platform-name">Platform</label>
                <select id="platform-name" value={platformName} onChange={(e) => setPlatformName(e.target.value)}>
                  {PLATFORM_OPTIONS.map((p) => (
                    <option key={p} value={p}>{p}</option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="platform-store-link">Link Toko (opsional)</label>
                <input
                  id="platform-store-link"
                  value={platformStoreLink}
                  onChange={(e) => setPlatformStoreLink(e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="platform-managed-since">Dikelola Sejak (opsional)</label>
                <input
                  id="platform-managed-since"
                  type="date"
                  value={platformManagedSince}
                  onChange={(e) => setPlatformManagedSince(e.target.value)}
                />
              </div>
            </div>
            <div>
              <button type="submit" className="btn btnSecondary btnSm" disabled={platformSubmitting}>
                {platformSubmitting ? 'Menambahkan...' : '+ Tambah Platform'}
              </button>
            </div>
          </form>
        )}
      </section>

      <section className="card">
        <div className="cardHeader">
          <h2>Sales Allocation</h2>
        </div>
        {client.sales_allocation.length === 0 ? (
          <div className="emptyState">Belum ada alokasi sales.</div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Salesperson</th>
                  <th>Persen</th>
                </tr>
              </thead>
              <tbody>
                {client.sales_allocation.map((a) => (
                  <tr key={a.salesperson_id}>
                    <td>{a.salesperson_id}</td>
                    <td>{(a.basis_points / 100).toFixed(2)}%</td>
                  </tr>
                ))}
                <tr>
                  <td><strong>Total</strong></td>
                  <td><strong>{allocationTotalPct.toFixed(2)}%</strong></td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Delivery Klien — SATU tempat, dua tabel yang sengaja tetap terpisah.
          Keduanya memang terlihat mirip (tabel ber-ID di halaman klien yang
          sama), dan pertanyaannya wajar: kenapa bukan satu tabel saja? Karena
          barisnya bukan benda yang sama dan tidak punya kunci bersama:
            - `Services` = SVC-, satu baris per JASA yang dibeli (lahir dari
              closing / renewal). Pintunya: "Kelola Klien" (hub layanan: Plan →
              Strategy & Plan → Brief), Hold, Void.
            - `Riset & Interview Klien` = ITV-, satu baris per SESI riset awal + interview
              + verdict. `interview.service_id` boleh null: sesi tingkat KLIEN
              tidak menempel pada Service mana pun (domain `openKelolaKlien`),
              jadi menggabungkannya jadi satu tabel akan memaksa baris yatim.
          Yang bisa diperbaiki — dan diperbaiki di sini — adalah navigasinya:
          keduanya dulu terpisah oleh panel Renewal, sekarang berdampingan di
          bawah satu judul, masing-masing dengan satu kalimat penjelas, dan
          barisnya saling menaut (Service → sesi yang mencakupnya, dan
          sebaliknya). Anchor `#interview` dipertahankan: Service hub
          menautkannya. */}
      {/* Bridge MSDPS (keputusan pemilik 2026-11-05) — daftar kerja order MEAGO +
          link Google Drive per layanan. Dirender hanya bila klien punya order bridge. */}
      <RincianOrderMsdpsPanel
        clientId={id}
        bolehUbah={isAccountStaff(role) || isAccountLead(role) || !!role?.director}
      />

      <section className="card" id="delivery">
        <div className="cardHeader">
          <h2>Delivery Klien</h2>
        </div>

        <h3 style={{ fontSize: 14, marginBottom: 2 }}>Services &mdash; yang dibeli klien</h3>
        <p className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
          Satu baris per jasa (SVC-) yang lahir dari closing atau renewal. <strong>Kelola Klien</strong>{' '}
          membuka hub layanan &mdash; tentukan kebutuhan Plan, susun Strategy &amp; Plan, lalu buat
          Brief. Di sini juga pengajuan Hold, Void, dan Refund (diverifikasi Finance).
        </p>
        {voidError && <div className="alert alertError" role="alert">{voidError}</div>}
        {voidMessage && <div className="alert alertSuccess" role="status">{voidMessage}</div>}
        {refundBaruDisetujui.map((r) => (
          <div key={r.id} className="alert alertSuccess" role="status">
            Refund {r.id} disetujui dan diproses Finance. Status layanan {r.service_id} berubah menjadi{' '}
            {REFUNDED_STATUS}.
          </div>
        ))}
        {/* The Service ID is not decoration: every M6 §4/§5 door is keyed by it
            (Strategy & Plan, Brief breakdown, the plan-flag override). It was in
            the payload all along but never rendered, so the AM had a status to
            look at and no way to act on it. */}
        {client.services.length === 0 ? (
          <div className="emptyState">Belum ada service.</div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Service ID</th>
                  <th>Nama</th>
                  <th>Harga Standar</th>
                  <th>Status</th>
                  {showInterviewLog && <th>Riset &amp; Interview</th>}
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {client.services.map((s) => (
                  <tr key={s.id}>
                    <td>
                      {canOpenServiceHub ? (
                        <Link href={`/account/services/${encodeURIComponent(s.id)}`}>{s.id}</Link>
                      ) : (
                        s.id
                      )}
                    </td>
                    <td>{s.name}</td>
                    <td>{s.standard_price}</td>
                    <td><StatusBadge status={s.status} /></td>
                    {/* Tautan silang ke tabel di bawah. Pertanyaan "sesi Kelola
                        Klien mana yang menutupi jasa ini?" dulu hanya bisa
                        dijawab dengan membandingkan dua tabel pakai mata. */}
                    {showInterviewLog && (
                      <td>
                        {(() => {
                          const iv = interviews.find((row) => row.service_id === s.id);
                          if (iv) return <InterviewRef id={iv.id} tautkan={canManageInterview} />;
                          const umum = interviews.find((row) => row.service_id === null);
                          return umum ? (
                            <span className="muted" style={{ fontSize: 12 }}>
                              <InterviewRef id={umum.id} tautkan={canManageInterview} /> (sesi klien)
                            </span>
                          ) : (
                            <span className="muted">&mdash;</span>
                          );
                        })()}
                      </td>
                    )}
                    <td>
                      {s.status === VOIDED_STATUS || s.status === REFUNDED_STATUS ? (
                        <span className="muted">Tidak ada aksi</span>
                      ) : (
                      <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                        {refundMenunggu.has(s.id) && (
                          <span className="badge badge-amber" title={`${refundMenunggu.get(s.id)?.id} — Void/Hold/Selesai diblok sampai Finance memutus`}>
                            Refund diajukan · Menunggu Verifikasi Finance
                          </span>
                        )}
                        {canOpenServiceHub && s.status !== VOIDED_STATUS && (
                          <Link
                            href={`/account/services/${encodeURIComponent(s.id)}`}
                            className="btn btnPrimary btnSm"
                          >
                            Kelola Klien
                          </Link>
                        )}
                        {canRequestHold && s.status === IN_EXECUTION_STATUS && !refundMenunggu.has(s.id) && (
                          <button
                            type="button"
                            className="btn btnSecondary btnSm"
                            disabled={holdPendingId !== null}
                            onClick={() => handleRequestHold(s.id, s.name)}
                          >
                            {holdPendingId === s.id ? 'Memproses...' : 'Ajukan Hold'}
                          </button>
                        )}
                        {s.status === HOLD_REQUESTED_STATUS && (
                          <>
                            <span className="badge badge-amber" title="Menunggu ACC Head of Account">Menunggu ACC</span>
                            {canApproveHold && (
                              <>
                                <button
                                  type="button"
                                  className="btn btnPrimary btnSm"
                                  disabled={holdPendingId !== null}
                                  onClick={() => handleApproveHold(s.id, s.name)}
                                >
                                  {holdPendingId === s.id ? '...' : 'Setujui Hold'}
                                </button>
                                <button
                                  type="button"
                                  className="btn btnGhost btnSm"
                                  disabled={holdPendingId !== null}
                                  onClick={() => handleRejectHold(s.id, s.name)}
                                >
                                  {holdPendingId === s.id ? '...' : 'Tolak'}
                                </button>
                              </>
                            )}
                          </>
                        )}
                        {canApproveHold && s.status === ON_HOLD_STATUS && (
                          <button
                            type="button"
                            className="btn btnPrimary btnSm"
                            disabled={holdPendingId !== null}
                            onClick={() => handleResume(s.id, s.name)}
                          >
                            {holdPendingId === s.id ? 'Memproses...' : 'Resume Service'}
                          </button>
                        )}
                        {canRequestClosure && s.status === IN_EXECUTION_STATUS && !refundMenunggu.has(s.id) && (
                          <button
                            type="button"
                            className="btn btnSecondary btnSm"
                            disabled={closurePendingId !== null}
                            onClick={() => handleRequestClosure(s.id, s.name)}
                          >
                            {closurePendingId === s.id ? 'Memproses...' : 'Ajukan Selesai'}
                          </button>
                        )}
                        {s.status === CLOSURE_REQUESTED_STATUS && (
                          <>
                            <span className="badge badge-amber" title="Menunggu ACC SPV Account">Menunggu ACC</span>
                            {canApproveClosure && (
                              <>
                                <button
                                  type="button"
                                  className="btn btnPrimary btnSm"
                                  disabled={closurePendingId !== null}
                                  onClick={() => handleApproveClosure(s.id, s.name)}
                                >
                                  {closurePendingId === s.id ? '...' : 'Setujui Selesai'}
                                </button>
                                <button
                                  type="button"
                                  className="btn btnGhost btnSm"
                                  disabled={closurePendingId !== null}
                                  onClick={() => handleRejectClosure(s.id, s.name)}
                                >
                                  {closurePendingId === s.id ? '...' : 'Tolak'}
                                </button>
                              </>
                            )}
                          </>
                        )}
                        {/* Void Service dua-langkah (T-2d): hanya dua origin
                            [In Execution]/[On Hold]. Tiga state pra-eksekusi
                            di bawah TETAP instan (voidService lama). */}
                        {canRequestVoid && !refundMenunggu.has(s.id) &&
                          (s.status === IN_EXECUTION_STATUS || s.status === ON_HOLD_STATUS) && (
                            <button
                              type="button"
                              className="btn btnDanger btnSm"
                              disabled={voidTwoStepPendingId !== null}
                              onClick={() => handleRequestVoid(s.id, s.name)}
                            >
                              {voidTwoStepPendingId === s.id ? 'Memproses...' : 'Ajukan Void'}
                            </button>
                        )}
                        {s.status === VOID_REQUESTED_STATUS && (
                          <>
                            <span className="badge badge-amber" title="Menunggu ACC Head of Account">Menunggu ACC</span>
                            {canApproveVoid && (
                              <>
                                <button
                                  type="button"
                                  className="btn btnDanger btnSm"
                                  disabled={voidTwoStepPendingId !== null}
                                  onClick={() => handleApproveVoid(s.id, s.name)}
                                >
                                  {voidTwoStepPendingId === s.id ? '...' : 'Setujui Void'}
                                </button>
                                <button
                                  type="button"
                                  className="btn btnGhost btnSm"
                                  disabled={voidTwoStepPendingId !== null}
                                  onClick={() => handleRejectVoid(s.id, s.name)}
                                >
                                  {voidTwoStepPendingId === s.id ? '...' : 'Tolak'}
                                </button>
                              </>
                            )}
                          </>
                        )}
                        {/* Void instan — HANYA tiga state pra-eksekusi (M4-OA-5
                            lama, tidak disentuh T-2d). Digerbang canApproveVoid
                            (== canVoidService server-side: Account Lead/Director)
                            supaya tombol ini tidak tampil untuk semua peran. */}
                        {canApproveVoid && PRE_EXECUTION_STATUSES.has(s.status) && !refundMenunggu.has(s.id) && (
                          <button
                            type="button"
                            className="btn btnDanger btnSm"
                            disabled={voidPendingId !== null}
                            onClick={() => handleVoid(s.id, s.name)}
                          >
                            {voidPendingId === s.id ? 'Memproses...' : 'Void Service'}
                          </button>
                        )}
                        {/* Refund (2026-12-11): pra-eksekusi → "Refund", berjalan
                            ([In Execution]/[On Hold]) → "Ajukan Refund". Nonaktif
                            selama ada pengajuan menunggu (tidak boleh dobel). */}
                        {canRequestRefund && bisaDirefund(s.status) && (
                          <button
                            type="button"
                            className="btn btnSm"
                            style={REFUND_BUTTON_STYLE}
                            disabled={refundPendingId !== null || refundMenunggu.has(s.id)}
                            title={refundMenunggu.has(s.id) ? 'Sudah ada pengajuan refund yang menunggu verifikasi Finance' : undefined}
                            onClick={() => handleRefund(s.id, s.name, s.standard_price, s.status)}
                          >
                            {refundPendingId === s.id ? 'Memproses...' : labelTombolRefund(s.status)}
                          </button>
                        )}
                      </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {showInterviewLog && (
          <>
            <h3 id="interview" style={{ fontSize: 14, margin: '22px 0 2px', scrollMarginTop: 16 }}>
              Riset &amp; Interview Klien &mdash; riset awal, interview &amp; verdict
            </h3>
            <p className="muted" style={{ fontSize: 12, marginBottom: 10 }}>
              Satu baris per <strong>sesi</strong> (ITV-), bukan per jasa: riset awal &rarr; jadwal
              &rarr; interview &rarr; verdict &rarr; prasyarat. Sesi tanpa Service berlaku untuk
              seluruh klien; sesi yang menyebut Service hanya mencakup jasa itu.
            </p>
            {interviewError && <div className="alert alertError" role="alert">{interviewError}</div>}
            {interviewsError && <div className="alert alertError" role="alert">{interviewsError}</div>}

            {/* Riwayat Kelola Klien — sessions with saved work: a submitted riset
                awal, a schedule, a started/submitted interview, or a cancellation
                (blank never-touched attempts are filtered server-side). A running
                riset awal is reached through the button below, which resumes. */}
            {interviews.length > 0 ? (
              <div className="table-wrap" style={{ marginBottom: 12 }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>Interview ID</th>
                      <th>Cakupan</th>
                      <th>Status</th>
                      <th>Riset awal</th>
                      <th>Verdict</th>
                      <th>Prasyarat</th>
                      <th>Dibuat</th>
                    </tr>
                  </thead>
                  <tbody>
                    {interviews.map((iv) => (
                      <tr key={iv.id}>
                        <td>
                          <InterviewRef id={iv.id} tautkan={canManageInterview} />
                          {iv.versi_no > 1 && (
                            <span className="muted" style={{ fontSize: 12 }}> · v{iv.versi_no}</span>
                          )}
                        </td>
                        {/* Sisi lain tautan silang. Sesi tanpa service_id BERLAKU
                            untuk seluruh klien (domain `openKelolaKlien`) — itu
                            fakta, bukan data yang hilang, jadi jangan '—'. */}
                        <td>
                          {iv.service_id ? (
                            canOpenServiceHub ? (
                              <Link href={`/account/services/${encodeURIComponent(iv.service_id)}`}>
                                {iv.service_id}
                              </Link>
                            ) : (
                              iv.service_id
                            )
                          ) : (
                            <span className="muted" style={{ fontSize: 12 }}>Seluruh klien</span>
                          )}
                        </td>
                        <td>
                          <span className={`badge badge-${interviewStatusTone(iv.status)}`}>{iv.status}</span>
                        </td>
                        {/* Langkah 1 — the measured research step. `—` while it is
                            still running: an unfinished step has no duration yet. */}
                        <td>
                          {iv.riset_awal_status ? (
                            <>
                              <span className={`badge badge-${risetAwalStatusTone(iv.riset_awal_status)}`}>
                                {iv.riset_awal_status}
                              </span>{' '}
                              <span className="muted" style={{ fontSize: 12 }}>
                                {formatDurasiMenit(iv.riset_awal_durasi_menit)}
                              </span>
                            </>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                        <td>
                          {iv.verdict ? (
                            <span className={`badge badge-${verdictTone(iv.verdict)}`}>
                              {VERDICT_LABELS[iv.verdict] ?? iv.verdict}
                            </span>
                          ) : (
                            <span className="muted">—</span>
                          )}
                        </td>
                        <td>
                          {iv.prasyarat_status ? (PRASYARAT_LABELS[iv.prasyarat_status] ?? iv.prasyarat_status) : '—'}
                        </td>
                        <td>{formatDate(iv.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted" style={{ fontSize: 13 }}>
                Belum ada sesi Riset &amp; Interview yang tercatat untuk klien ini. Gunakan tombol di bawah untuk
                membukanya — riset awal langsung mulai terhitung, dan sesi muncul di sini begitu riset awal
                disubmit, jadwal diisi, atau interview dimulai.
              </p>
            )}

            {canManageInterview ? (
              <button type="button" className="btn btnPrimary" disabled={creatingInterview} onClick={handleOpenInterview}>
                {creatingInterview ? 'Membuka…' : 'Mulai Riset & Interview'}
              </button>
            ) : (
              <p className="muted" style={{ fontSize: 12 }}>
                🔒 Read-only untuk Sales &mdash; sesi dibuka dan dikerjakan oleh Account Manager.
              </p>
            )}
          </>
        )}
      </section>

      <ContractSection clientId={id} canManage={canManageContractWindow(role)} />

      <RenewalPanel
        clientId={id}
        salesPicId={client.sales_pic_id}
        role={role}
        employeeId={employee?.employee_id ?? null}
      />

      <section className="card">
        <div className="cardHeader">
          <h2>Koreksi Field</h2>
        </div>
        <form className="form" onSubmit={handleCorrection}>
          {correctionError && <div className="alert alertError" role="alert">{correctionError}</div>}
          {correctionResult && correctionResult.length > 0 && (
            <div className="alert alertSuccess" role="status">
              {correctionResult.map((c) => (
                <div key={c.field}>
                  {c.field}: {c.before || '—'} &rarr; {c.after || '—'}
                </div>
              ))}
            </div>
          )}
          <div className="formRow">
            <div className="field">
              <label htmlFor="correction-field">Field</label>
              <select
                id="correction-field"
                value={correctionField}
                onChange={(e) => setCorrectionField(e.target.value)}
              >
                {EDITABLE_FIELDS.map((f) => (
                  <option key={f.field} value={f.field}>{f.label}</option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="correction-value">Nilai Baru</label>
              <input
                id="correction-value"
                required
                value={correctionValue}
                onChange={(e) => setCorrectionValue(e.target.value)}
              />
            </div>
          </div>
          <div>
            <button type="submit" className="btn btnPrimary" disabled={correctionSubmitting}>
              {correctionSubmitting ? 'Menyimpan...' : 'Simpan Koreksi'}
            </button>
          </div>
        </form>
      </section>

      {/* T-4c (RM-11) — Upcoming Milestones terstruktur */}
      <MilestonesSection clientId={id} canManage={canRequestHold} />

      {/* Improvement Req Account butir 5 (2026-09-30) — log aktivitas per
          klien, dari assign AM oleh Head sampai Service selesai. Gerbangnya
          sama dengan hub Service (AM/lead Account/OD/Director); server tetap
          memutus AM mana yang pemilik. */}
      {canOpenServiceHub && <ClientActivityLogPanel clientId={id} />}
    </div>
  );
}

/**
 * MilestonesSection — T-4c / RM-11 Upcoming Milestones. Self-contained (fetches
 * its own list) so it never complicates the client page's main load. canManage
 * mirrors the server gate (Account any level / Director); OD is read-only.
 */
/** ID sesi ITV — ditautkan ke rekaman penuh hanya untuk peran Account (rekaman penuh internal Account). */
function InterviewRef({ id, tautkan }: { id: string; tautkan: boolean }) {
  return tautkan ? <Link href={`/account/interview/${id}`}>{id}</Link> : <>{id}</>;
}

function MilestonesSection({ clientId, canManage }: { clientId: string; canManage: boolean }) {
  const [rows, setRows] = useState<Milestone[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  // 403 saat memuat = panel ini bukan hak pembaca (OBS-1). Sembunyikan.
  const [terlarang, setTerlarang] = useState(false);
  const [title, setTitle] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await listMilestones(clientId);
      setRows(res.data);
    } catch (err) {
      if (isForbidden(err)) {
        setTerlarang(true);
        return;
      }
      setError(errorMessage(err));
    }
  }, [clientId]);

  useEffect(() => {
    load();
  }, [load]);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (title.trim() === '' || targetDate === '') {
      setError('[data tidak lengkap, silahkan lengkapi semua pertanyaan wajib!]');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await createMilestone(clientId, title.trim(), targetDate);
      setTitle('');
      setTargetDate('');
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function move(id: string, to: string) {
    setBusy(true);
    setError(null);
    try {
      await transitionMilestone(id, to);
      await load();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (terlarang) return null;

  return (
    <section className="card">
      <h2>Upcoming Milestones</h2>
      <p className="muted" style={{ marginBottom: '12px' }}>
        Tonggak yang akan datang untuk klien ini (judul + tanggal target). Ditandai selesai atau dibatalkan.
      </p>
      {error && <div className="alert alertError" role="alert">{error}</div>}

      {rows === null ? (
        <p className="muted">Memuat...</p>
      ) : rows.length === 0 ? (
        <p className="muted">Belum ada milestone.</p>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Tonggak</th>
                <th>Tanggal Target</th>
                <th>Status</th>
                {canManage && <th style={{ textAlign: 'center' }}>Aksi</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((m) => (
                <tr key={m.id}>
                  <td>{m.title}</td>
                  <td>{m.target_date}</td>
                  <td>
                    <span
                      className={`badge ${
                        m.status === MILESTONE_DONE ? 'badge-green' : m.status === MILESTONE_CANCELLED ? 'badge-red' : 'badge-amber'
                      }`}
                    >
                      {m.status}
                    </span>
                  </td>
                  {canManage && (
                    <td style={{ textAlign: 'center' }}>
                      {m.status === MILESTONE_UPCOMING ? (
                        <div className="row" style={{ gap: 6, justifyContent: 'center' }}>
                          <button className="btn btnPrimary btnSm" disabled={busy} onClick={() => move(m.id, MILESTONE_DONE)}>
                            Selesai
                          </button>
                          <button className="btn btnGhost btnSm" disabled={busy} onClick={() => move(m.id, MILESTONE_CANCELLED)}>
                            Batalkan
                          </button>
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {canManage && (
        <form onSubmit={add} className="form" style={{ marginTop: '16px' }}>
          <div className="formRow">
            <div className="field">
              <label htmlFor="mls-title">Tonggak baru</label>
              <input id="mls-title" type="text" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="mis. Launch campaign Ramadhan" />
            </div>
            <div className="field">
              <label htmlFor="mls-date">Tanggal Target</label>
              <input id="mls-date" type="date" value={targetDate} onChange={(e) => setTargetDate(e.target.value)} />
            </div>
          </div>
          <div>
            <button type="submit" className="btn btnPrimary" disabled={busy}>
              {busy ? 'Menyimpan...' : 'Tambah Milestone'}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

/**
 * ClientBoardSection — M11 Unified Board, folded into the Client Record
 * (DECISIONS 2026-08-14 "board merge"). The standalone /board picker page is
 * retired: its only job was resolving a Client id, which the roster already
 * does, so the board now renders here with the client already in context.
 *
 * Self-fetching (like MilestonesSection) so a board error never blanks the
 * record. Division/PIC/overdue filters are client-side — backend GET /board
 * accepts only `client=` (M11 brief §5 "TIDAK TERSEDIA"), so they narrow the
 * already-fetched set, mirroring the retired board page's behaviour exactly.
 */
function ClientBoardSection({ clientId }: { clientId: string }) {
  const [cards, setCards] = useState<Card[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // 403 saat memuat = board ini bukan hak pembaca (OBS-1). Sembunyikan.
  const [terlarang, setTerlarang] = useState(false);

  const [filterDivision, setFilterDivision] = useState('');
  const [filterPic, setFilterPic] = useState('');
  const [filterOverdueOnly, setFilterOverdueOnly] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getBoard(clientId);
      setCards(res.data);
    } catch (err) {
      if (isForbidden(err)) {
        setTerlarang(true);
        setCards(null);
        return;
      }
      setError(errorMessage(err));
      setCards(null);
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  useEffect(() => {
    load();
  }, [load]);

  const filteredCards = cards
    ? cards.filter((c) => {
        if (filterDivision && c.division !== filterDivision) return false;
        if (filterPic && !(c.pic ?? '').toLowerCase().includes(filterPic.trim().toLowerCase())) return false;
        if (filterOverdueOnly && !c.overdue) return false;
        return true;
      })
    : null;

  const knownColumns: readonly string[] = UNIVERSAL_COLUMNS;
  const extraColumns = filteredCards
    ? Array.from(new Set(filteredCards.map((c) => c.universal_column))).filter((c) => !knownColumns.includes(c))
    : [];
  const columns = [...UNIVERSAL_COLUMNS, ...extraColumns];
  const divisionOptions = cards ? Array.from(new Set(cards.map((c) => c.division))).sort() : [];

  if (terlarang) return null;

  return (
    <section className="card" id="board">
      <div className="cardHeader">
        <h2>Unified Board &middot; Proyek Lintas Divisi</h2>
        <button type="button" className="btn btnSecondary btnSm" disabled={loading} onClick={() => load()}>
          {loading ? 'Memuat...' : 'Refresh'}
        </button>
      </div>
      <p className="muted" style={{ marginBottom: 12 }}>
        Semua Brief/Asset/Booking/Session klien ini (M11), dipetakan ke Universal Column dari status native
        tiap modul (Creative/Ads/KOL/Live Stream).
      </p>

      {cards && cards.length > 0 && (
        <div className="formRow">
          <div className="field">
            <label htmlFor="cb-filter-division">Divisi</label>
            <select id="cb-filter-division" value={filterDivision} onChange={(e) => setFilterDivision(e.target.value)}>
              <option value="">Semua Divisi</option>
              {divisionOptions.map((d) => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="cb-filter-pic">PIC</label>
            <input
              id="cb-filter-pic"
              placeholder="Filter PIC..."
              value={filterPic}
              onChange={(e) => setFilterPic(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="cb-filter-overdue">Overdue</label>
            <label className="row" style={{ gap: 6, fontSize: 13 }}>
              <input
                id="cb-filter-overdue"
                type="checkbox"
                checked={filterOverdueOnly}
                onChange={(e) => setFilterOverdueOnly(e.target.checked)}
              />
              Hanya yang overdue
            </label>
          </div>
        </div>
      )}

      {loading && <p className="muted">Memuat board...</p>}
      {error && <div className="alert alertError" role="alert">{error}</div>}
      {!loading && !error && filteredCards && filteredCards.length === 0 && (
        <div className="emptyState">
          {cards && cards.length > 0
            ? 'Tidak ada Brief yang cocok dengan filter ini.'
            : 'Belum ada Brief untuk klien ini.'}
        </div>
      )}
      {!loading && !error && filteredCards && filteredCards.length > 0 && (
        <div className="table-wrap" style={{ display: 'flex', gap: 12, padding: 12, alignItems: 'flex-start' }}>
          {columns.map((col) => {
            const colCards = filteredCards.filter((c) => c.universal_column === col);
            return (
              <div key={col} style={{ flex: '0 0 260px', minWidth: 260 }}>
                <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                  <strong style={{ fontSize: 13 }}>{col}</strong>
                  <span className="muted" style={{ fontSize: 12 }}>{colCards.length}</span>
                </div>
                <div className="stack" style={{ gap: 8 }}>
                  {colCards.length === 0 ? (
                    <div className="muted" style={{ fontSize: 12 }}>&mdash;</div>
                  ) : (
                    colCards.map((c) => <BoardCard key={`${c.type}-${c.id}`} card={c} />)
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
