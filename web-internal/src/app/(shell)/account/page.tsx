'use client';

import { Fragment, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { LEVEL_STAFF, useAssignableEmployees } from '@/lib/directory';
import EmployeePicker from '@/components/EmployeePicker';
import { TablePager, TableSearchBox, useTableControls } from '@/components/TablePager';
import { noSearchMatchMessage, normalizeSearch, paginate } from '@/lib/table-pager';
import {
  ACCOUNT_DIVISION,
  assignAM,
  canManageAssignment,
  canReadIntake,
  filterServiceQueueGroups,
  listIntake,
  listServiceQueue,
  listStrategies,
  listWorkload,
  matchesIntakeSearch,
  nextOnboardingStep,
  reassignAM,
  STRATEGY_SUBMITTED,
  type AMWorkload,
  type ServiceQueueFilter,
  type IntakeClient,
  type ServiceQueueRow,
  type Strategy,
} from '@/lib/account';
import { listStrategiQueue, type StrategiQueueRow } from '@/lib/strategi';
import StatusBadge from '@/components/StatusBadge';

/**
 * QA (2026-08-26): the "Strategy & Plan" card below lists the legacy M6 §4
 * `STR-` queue side by side with the decided `Strategi (STRG-)` queue right
 * under it — two same-shaped "Semua / Menunggu Persetujuan" pickers on one
 * page confused the AM team about which one to work from. Same fix as the
 * Service hub (`SHOW_LEGACY_STR_PATH`, `/account/services/[id]/page.tsx`):
 * hide the card, keep the code — STR- is NOT retired (SESI31 keputusan #6),
 * flip this to `true` to bring the legacy queue back (e.g. to action an
 * existing STR- record). See docs/DECISIONS.md 2026-08-26.
 */
const SHOW_LEGACY_STR_QUEUE = false;

function formatDate(value: string | null | undefined) {
  if (!value) return '—';
  return new Date(value).toLocaleString('id-ID');
}

export default function AccountWorkspacePage() {
  const { role } = useAuth();
  const router = useRouter();

  const showIntake = canReadIntake(role);
  const canManage = canManageAssignment(role);

  // Intake queue
  const [intake, setIntake] = useState<IntakeClient[] | null>(null);
  const [intakeLoading, setIntakeLoading] = useState(true);
  const [intakeError, setIntakeError] = useState<string | null>(null);

  // Workload
  const [workload, setWorkload] = useState<AMWorkload[] | null>(null);
  const [workloadLoading, setWorkloadLoading] = useState(true);
  const [workloadError, setWorkloadError] = useState<string | null>(null);
  // AM yang daftar klien aktifnya sedang dibuka (klik angka "Klien Aktif").
  const [workloadOpenAm, setWorkloadOpenAm] = useState<string | null>(null);

  // Service queue (§3 Rule 4) — the AM's own work list, and the ONLY navigable
  // door into §4/§5. Every actor who reaches this page may read it (the endpoint
  // scopes itself: AM → own clients, lead/OD/Director → all).
  const [services, setServices] = useState<ServiceQueueRow[] | null>(null);
  const [servicesLoading, setServicesLoading] = useState(true);
  const [servicesError, setServicesError] = useState<string | null>(null);
  const [serviceFilter, setServiceFilter] = useState<ServiceQueueFilter>('onboarding');
  // Search + pagination (feedback Yulianti 6 Des 2026) — client-side; kedua
  // endpoint sudah mengembalikan daftar penuh yang ter-scope per role.
  const serviceTable = useTableControls('cdps.account.serviceQueue.pageSize');
  const intakeTable = useTableControls('cdps.account.intake.pageSize');

  // Strategies
  const [strategies, setStrategies] = useState<Strategy[] | null>(null);
  const [strategiesLoading, setStrategiesLoading] = useState(true);
  const [strategiesError, setStrategiesError] = useState<string | null>(null);
  const [strategyFilter, setStrategyFilter] = useState<'all' | 'inbox'>('all');

  // Strategi (STRG-) — the M6A queue, separate from the legacy STR- one above
  // (owner QA 2026-08-26: a submitted STRG- version had nowhere for SPV/Head
  // of Account to find and approve it from `/account`).
  const [strategiQueue, setStrategiQueue] = useState<StrategiQueueRow[] | null>(null);
  const [strategiQueueLoading, setStrategiQueueLoading] = useState(true);
  const [strategiQueueError, setStrategiQueueError] = useState<string | null>(null);
  const [strategiQueueFilter, setStrategiQueueFilter] = useState<'all' | 'inbox'>('all');

  // Assign AM (per-row → a panel with the AM picker; no more window.prompt)
  const [assignTarget, setAssignTarget] = useState<IntakeClient | null>(null);
  const [assignAmId, setAssignAmId] = useState('');
  const [assignPendingId, setAssignPendingId] = useState<string | null>(null);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [assignMessage, setAssignMessage] = useState<string | null>(null);

  // The AM directory — Account-division STAFF, exactly what `validateAMCandidate`
  // accepts (§3 Rule 2). Fetched only for the roles that may assign, so a staff
  // AM does not fire a request for a control they never see.
  const {
    employees: amCandidates,
    loading: amLoading,
    error: amError,
  } = useAssignableEmployees(ACCOUNT_DIVISION, LEVEL_STAFF, canManage);

  // Reassign AM (form)
  const [reClient, setReClient] = useState('');
  const [reAm, setReAm] = useState('');
  const [reReason, setReReason] = useState('');
  const [reSubmitting, setReSubmitting] = useState(false);
  const [reError, setReError] = useState<string | null>(null);
  const [reMessage, setReMessage] = useState<string | null>(null);

  // Open-by-id navigation
  const [serviceIdInput, setServiceIdInput] = useState('');

  const loadIntake = useCallback(async () => {
    if (!showIntake) {
      setIntakeLoading(false);
      setWorkloadLoading(false);
      return;
    }
    setIntakeLoading(true);
    setIntakeError(null);
    try {
      const res = await listIntake();
      setIntake(res.data);
    } catch (err) {
      setIntakeError(errorMessage(err));
    } finally {
      setIntakeLoading(false);
    }
  }, [showIntake]);

  const loadWorkload = useCallback(async () => {
    if (!showIntake) return;
    setWorkloadLoading(true);
    setWorkloadError(null);
    try {
      const res = await listWorkload();
      setWorkload(res.data);
    } catch (err) {
      setWorkloadError(errorMessage(err));
    } finally {
      setWorkloadLoading(false);
    }
  }, [showIntake]);

  const loadServices = useCallback(async () => {
    setServicesLoading(true);
    setServicesError(null);
    try {
      const res = await listServiceQueue();
      setServices(res.data);
    } catch (err) {
      setServicesError(errorMessage(err));
    } finally {
      setServicesLoading(false);
    }
  }, []);

  const loadStrategies = useCallback(async () => {
    setStrategiesLoading(true);
    setStrategiesError(null);
    try {
      const res = await listStrategies();
      setStrategies(res.data);
    } catch (err) {
      setStrategiesError(errorMessage(err));
    } finally {
      setStrategiesLoading(false);
    }
  }, []);

  const loadStrategiQueue = useCallback(async () => {
    setStrategiQueueLoading(true);
    setStrategiQueueError(null);
    try {
      const res = await listStrategiQueue();
      setStrategiQueue(res.data);
    } catch (err) {
      setStrategiQueueError(errorMessage(err));
    } finally {
      setStrategiQueueLoading(false);
    }
  }, []);

  useEffect(() => {
    loadIntake();
    loadWorkload();
    loadServices();
    loadStrategies();
    loadStrategiQueue();
  }, [loadIntake, loadWorkload, loadServices, loadStrategies, loadStrategiQueue]);

  /** Opens the assign panel for one intake row (nothing is sent yet). */
  function openAssign(client: IntakeClient) {
    setAssignTarget(client);
    setAssignAmId('');
    setAssignError(null);
    setAssignMessage(null);
  }

  async function handleAssign() {
    if (!assignTarget || assignAmId === '') return;
    const clientId = assignTarget.client_id;
    setAssignError(null);
    setAssignMessage(null);
    setAssignPendingId(clientId);
    try {
      const res = await assignAM(clientId, assignAmId);
      const am = amCandidates?.find((e) => e.employee_id === res.assigned_am);
      setAssignMessage(
        `AM ${am ? `${am.nama} (${res.assigned_am})` : res.assigned_am} ditugaskan untuk ${res.client_id}. ` +
          'Semua layanan klien ini kini ada di antrean Kelola Klien AM tersebut.',
      );
      setAssignTarget(null);
      setAssignAmId('');
      await loadIntake();
      await loadWorkload();
      // The client just LEFT the intake queue and ENTERED the service queue —
      // refresh both, or the row appears to vanish into nothing.
      await loadServices();
    } catch (err) {
      setAssignError(errorMessage(err));
    } finally {
      setAssignPendingId(null);
    }
  }

  async function handleReassign(e: FormEvent) {
    e.preventDefault();
    setReError(null);
    setReMessage(null);
    setReSubmitting(true);
    try {
      const res = await reassignAM(reClient.trim(), reAm, reReason);
      setReMessage(
        `AM klien ${res.client_id} diubah dari ${res.previous_am || '—'} ke ${res.assigned_am}.`,
      );
      setReReason('');
      await loadWorkload();
    } catch (err) {
      setReError(errorMessage(err));
    } finally {
      setReSubmitting(false);
    }
  }

  function handleOpenService(e: FormEvent) {
    e.preventDefault();
    const id = serviceIdInput.trim();
    if (id) router.push(`/account/services/${encodeURIComponent(id)}`);
  }

  const visibleStrategies =
    strategies && strategyFilter === 'inbox'
      ? strategies.filter((s) => s.status === STRATEGY_SUBMITTED)
      : strategies;

  const visibleStrategiQueue =
    strategiQueue && strategiQueueFilter === 'inbox'
      ? strategiQueue.filter((s) => s.status === 'Diajukan')
      : strategiQueue;

  // Urutan wajib: toggle → search (level klien) → grup → halaman (per GRUP klien,
  // jadi klien multi-layanan tidak pernah terbelah di dua halaman).
  const serviceGroups = useMemo(
    () => (services ? filterServiceQueueGroups(services, serviceFilter, serviceTable.query) : null),
    [services, serviceFilter, serviceTable.query],
  );
  const servicePage = serviceGroups ? paginate(serviceGroups, serviceTable.page, serviceTable.pageSize) : null;
  const serviceSearching = normalizeSearch(serviceTable.query) !== '';

  const filteredIntake = useMemo(
    () => (intake ? intake.filter((c) => matchesIntakeSearch(c, intakeTable.query)) : null),
    [intake, intakeTable.query],
  );
  const intakePage = filteredIntake ? paginate(filteredIntake, intakeTable.page, intakeTable.pageSize) : null;
  const intakeSearching = normalizeSearch(intakeTable.query) !== '';

  /** Ganti toggle ⇒ kembali ke halaman 1; kata kunci tetap dipertahankan. */
  function changeServiceFilter(next: ServiceQueueFilter) {
    setServiceFilter(next);
    serviceTable.resetPage();
  }

  /**
   * Per-AM workload note inside the picker (§3 Rule 5): the count is a REFERENCE,
   * not a hard cap, and it belongs next to the choice it informs — the table below
   * only lists AMs who already own clients, so an AM with zero is invisible there
   * and looks unavailable when they are in fact the freest person on the team.
   */
  const workloadHint = (employeeId: string): string => {
    const row = workload?.find((w) => w.am_employee_id === employeeId);
    return `${row?.active_client_count ?? 0} klien aktif`;
  };

  /**
   * Shared by BOTH AM doors (assign + reassign), so the answer to "kenapa nama X
   * tidak ada?" cannot drift between them. It names the real mechanism: the list
   * is driven by `role_mappings`, and AM vs CRO is a jabatan label on the same
   * CDPS role (owner 2026-08-04 — the two differ only in the client's service
   * tier, which CDPS does not model as a role).
   */
  const amPickerNote = (
    <>
      Daftar = karyawan <strong>aktif</strong> yang jabatan HRIS-nya dipetakan ke{' '}
      <strong>Account/staff</strong>. AM dan CRO fungsinya sama (yang berbeda hanya level layanan
      kliennya), jadi keduanya muncul di sini. Ada nama yang belum muncul? Petakan jabatannya di{' '}
      <Link href="/admin/role-mappings">Admin &rsaquo; Role Mapping</Link>.
    </>
  );

  return (
    <div className="stack">
      <div>
        <h1>Account &amp; Service</h1>
        <p className="muted">
          Workspace Account (M6) &mdash; intake &amp; penunjukan AM, Strategy &amp; Plan, Brief, dan komplain.
        </p>
      </div>

      {/* §3 Rule 4 — the AM's personal queue. First on the page because it is the
          work: every §4/§5 door is keyed by a Service ID, and before this list
          existed the only way to obtain one was to already know it. */}
      <section className="card">
        <div className="cardHeader">
          <h2>Antrean Layanan Klien</h2>
          <div className="row" style={{ gap: 8 }}>
            <button
              type="button"
              className={`btn btnSm ${serviceFilter === 'onboarding' ? 'btnPrimary' : 'btnSecondary'}`}
              onClick={() => changeServiceFilter('onboarding')}
            >
              Perlu Dikelola
            </button>
            <button
              type="button"
              className={`btn btnSm ${serviceFilter === 'all' ? 'btnPrimary' : 'btnSecondary'}`}
              onClick={() => changeServiceFilter('all')}
            >
              Semua
            </button>
          </div>
        </div>
        <p className="muted" style={{ fontSize: 13 }}>
          Layanan klien yang Anda pegang. Kolom <strong>Langkah Berikutnya</strong> menunjukkan pintu yang
          harus dibuka: layanan <em>plan-gated</em>{' '}
          wajib punya Strategy &amp; Plan yang disetujui SPV sebelum Brief bisa dibuat (M6 §4 Rule 5),
          layanan <em>Direct</em> langsung ke Brief (§5 Rule 3).
        </p>
        <div style={{ marginBottom: 8 }}>
          <TableSearchBox id="service-queue-search" controls={serviceTable} />
        </div>
        {servicesLoading && <p className="muted">Memuat...</p>}
        {servicesError && <div className="alert alertError" role="alert">{servicesError}</div>}
        {!servicesLoading && !servicesError && servicePage && servicePage.total === 0 && (
          <div className="emptyState">
            {serviceSearching
              ? noSearchMatchMessage(serviceTable.query)
              : serviceFilter === 'onboarding'
                ? 'Tidak ada layanan yang menunggu dikelola.'
                : 'Belum ada layanan klien yang terlihat untuk peran Anda.'}
          </div>
        )}
        {!servicesLoading && !servicesError && servicePage && servicePage.total > 0 && (
          <>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Klien</th>
                  <th>Layanan</th>
                  <th>Service ID</th>
                  <th>Jalur</th>
                  <th>Status</th>
                  <th>Brief</th>
                  <th>Langkah Berikutnya</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {servicePage.items.map((group, groupIdx) => (
                  <Fragment key={group.clientId}>
                    {group.rows.map((s, idx) => {
                      const step = nextOnboardingStep(s);
                      return (
                        <tr key={s.service_id} className={groupIdx > 0 && idx === 0 ? 'group-start' : undefined}>
                          {idx === 0 && (
                            <td rowSpan={group.rows.length}>
                              <Link href={`/clients/${encodeURIComponent(s.client_id)}`}>{s.toko || s.client_id}</Link>
                              {group.rows.length > 1 && (
                                <div className="muted" style={{ fontSize: 11 }}>
                                  {group.rows.length} layanan dalam 1 order
                                </div>
                              )}
                            </td>
                          )}
                          <td>{s.name}</td>
                          <td>{s.service_id}</td>
                          <td>
                            {s.requires_strategy_plan ? (
                              <span className="badge badge-purple">Plan-gated</span>
                            ) : (
                              <span className="badge badge-gray">Direct</span>
                            )}
                            {s.overridden && (
                              <span className="muted" style={{ fontSize: 11, marginLeft: 6 }} title="Kebutuhan Strategy & Plan di-override dari pin Master Service List">
                                override
                              </span>
                            )}
                          </td>
                          <td><StatusBadge status={s.status} /></td>
                          <td>{s.brief_count}</td>
                          <td>
                            {step.label}
                            {s.strategy_id && (
                              <div className="muted" style={{ fontSize: 11 }}>
                                <Link href={`/account/strategies/${s.strategy_id}`}>{s.strategy_id}</Link>
                              </div>
                            )}
                          </td>
                          <td>
                            <Link
                              href={`/account/services/${encodeURIComponent(s.service_id)}`}
                              className="btn btnPrimary btnSm"
                            >
                              {step.kind === 'monitor' || step.kind === 'none' ? 'Buka' : 'Kelola'}
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <TablePager
            id="service-queue-pager"
            view={servicePage}
            pageSize={serviceTable.pageSize}
            onPageChange={serviceTable.setPage}
            onPageSizeChange={serviceTable.setPageSize}
          />
          </>
        )}
      </section>

      <div className="grid2">
        <section className="card">
          <div className="cardHeader">
            <h2>Navigasi Cepat</h2>
          </div>
          <div className="stack" style={{ gap: 8 }}>
            <Link href="/account/briefs" className="card" style={{ padding: 12 }}>
              <div style={{ fontWeight: 600 }}>Papan Brief (Kanban)</div>
              <div className="muted" style={{ fontSize: 12 }}>Antrean Brief per divisi eksekusi.</div>
            </Link>
            <Link href="/account/complaints" className="card" style={{ padding: 12 }}>
              <div style={{ fontWeight: 600 }}>Pintu Komplain</div>
              <div className="muted" style={{ fontSize: 12 }}>Catat &amp; kelola komplain per klien.</div>
            </Link>
          </div>
        </section>

        <section className="card">
          <div className="cardHeader">
            <h2>Buka Service</h2>
          </div>
          <p className="muted" style={{ fontSize: 13 }}>
            Masukkan Service ID (SVC-...) untuk mengelola Strategy &amp; Plan dan Brief layanan tsb.
          </p>
          <form className="form" onSubmit={handleOpenService}>
            <div className="field">
              <label htmlFor="open-service">Service ID</label>
              <input
                id="open-service"
                placeholder="SVC-YYYYMM-NNNN"
                value={serviceIdInput}
                onChange={(e) => setServiceIdInput(e.target.value)}
              />
            </div>
            <div>
              <button type="submit" className="btn btnPrimary" disabled={!serviceIdInput.trim()}>
                Buka
              </button>
            </div>
          </form>
        </section>
      </div>

      {showIntake && (
        <section className="card">
          <div className="cardHeader">
            <h2>Antrean Intake (Belum Ditugaskan)</h2>
          </div>
          {assignError && <div className="alert alertError" role="alert">{assignError}</div>}
          {assignMessage && <div className="alert alertSuccess" role="status">{assignMessage}</div>}

          {/* The assign panel. Opened by the row's button, so the dropdown is
              rendered once (not per row) and the client it applies to is named
              in the heading — the old window.prompt named it in the prompt text. */}
          {canManage && assignTarget && (
            <div className="card" style={{ padding: 12, marginBottom: 12 }}>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>
                Tugaskan AM untuk {assignTarget.toko || assignTarget.client_id}
                <span className="muted" style={{ fontWeight: 400 }}> &middot; {assignTarget.client_id}</span>
              </div>
              <EmployeePicker
                id="assign-am"
                label="Account Manager / CRO"
                required
                employees={amCandidates}
                loading={amLoading}
                error={amError}
                value={assignAmId}
                onChange={setAssignAmId}
                hint={(e) => workloadHint(e.employee_id)}
                note={amPickerNote}
                emptyHint={
                  'Belum ada karyawan Account/staff yang aktif. Satu klien hanya bisa dipegang staff ' +
                  'Account aktif — impor karyawannya di Admin › Karyawan, lalu petakan jabatan HRIS-nya ' +
                  '(Account Manager, CRO, dst.) ke Account/staff di Admin › Role Mapping.'
                }
              />
              <div className="row" style={{ gap: 8, marginTop: 8 }}>
                <button
                  type="button"
                  className="btn btnPrimary btnSm"
                  disabled={assignAmId === '' || assignPendingId !== null}
                  onClick={handleAssign}
                >
                  {assignPendingId === assignTarget.client_id ? 'Memproses...' : 'Tugaskan'}
                </button>
                <button
                  type="button"
                  className="btn btnSecondary btnSm"
                  disabled={assignPendingId !== null}
                  onClick={() => setAssignTarget(null)}
                >
                  Batal
                </button>
              </div>
            </div>
          )}
          <div style={{ marginBottom: 8 }}>
            <TableSearchBox id="intake-search" controls={intakeTable} />
          </div>
          {intakeLoading && <p className="muted">Memuat...</p>}
          {intakeError && <div className="alert alertError" role="alert">{intakeError}</div>}
          {!intakeLoading && !intakeError && intakePage && intakePage.total === 0 && (
            <div className="emptyState">
              {intakeSearching
                ? noSearchMatchMessage(intakeTable.query)
                : 'Tidak ada klien yang menunggu penunjukan AM.'}
            </div>
          )}
          {!intakeLoading && !intakeError && intakePage && intakePage.total > 0 && (
            <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Nama PIC</th>
                    <th>Toko</th>
                    <th>Kota</th>
                    <th>Kategori</th>
                    <th>Layanan Dibeli</th>
                    <th>Dirilis ke Account</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {intakePage.items.map((c) => (
                    <tr key={c.client_id}>
                      <td>{c.nama_pic || '—'}</td>
                      <td>{c.toko || '—'}</td>
                      <td>{c.kota || '—'}</td>
                      <td>{c.kategori || '—'}</td>
                      <td>
                        {c.services.length === 0 ? (
                          '—'
                        ) : (
                          <ul style={{ margin: 0, paddingLeft: 16 }}>
                            {c.services.map((sv) => (
                              <li key={sv.service_id}>
                                {sv.name || '—'}{' '}
                                <span className="muted" style={{ fontSize: 11 }}>{sv.service_id}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                        {c.services.length > 1 && (
                          <div className="muted" style={{ fontSize: 11 }}>{c.service_count} layanan</div>
                        )}
                      </td>
                      <td>{formatDate(c.released_to_account_at)}</td>
                      <td>
                        {canManage && (
                          <button
                            type="button"
                            className="btn btnPrimary btnSm"
                            disabled={assignPendingId !== null}
                            onClick={() => openAssign(c)}
                          >
                            {assignTarget?.client_id === c.client_id ? 'Pilih AM di atas' : 'Assign AM'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePager
              id="intake-pager"
              view={intakePage}
              pageSize={intakeTable.pageSize}
              onPageChange={intakeTable.setPage}
              onPageSizeChange={intakeTable.setPageSize}
            />
            </>
          )}
        </section>
      )}

      {showIntake && (
        <section className="card">
          <div className="cardHeader">
            <h2>Beban Kerja AM</h2>
          </div>
          <p className="muted" style={{ fontSize: 13 }}>
            Referensi saat menugaskan &mdash; jumlah klien aktif per AM (bukan batas keras). Klik angkanya untuk
            melihat daftar kliennya.
          </p>
          {workloadLoading && <p className="muted">Memuat...</p>}
          {workloadError && <div className="alert alertError" role="alert">{workloadError}</div>}
          {!workloadLoading && !workloadError && workload && workload.length === 0 && (
            <div className="emptyState">Belum ada AM dengan klien aktif.</div>
          )}
          {!workloadLoading && !workloadError && workload && workload.length > 0 && (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Account Manager</th>
                    <th>Klien Aktif</th>
                  </tr>
                </thead>
                <tbody>
                  {workload.map((w) => {
                    // Name from the same directory the picker uses; the endpoint
                    // returns ids only, and an id alone is not who anyone is.
                    const am = amCandidates?.find((e) => e.employee_id === w.am_employee_id);
                    const open = workloadOpenAm === w.am_employee_id;
                    const listId = `workload-clients-${w.am_employee_id}`;
                    return (
                      <Fragment key={w.am_employee_id}>
                        <tr>
                          <td>{am ? `${am.nama} (${w.am_employee_id})` : w.am_employee_id}</td>
                          <td>
                            <button
                              type="button"
                              className="btn btnGhost btnSm"
                              aria-expanded={open}
                              aria-controls={listId}
                              title={open ? 'Tutup daftar klien aktif' : 'Lihat daftar klien aktif'}
                              onClick={() => setWorkloadOpenAm(open ? null : w.am_employee_id)}
                            >
                              {w.active_client_count} {open ? '▴' : '▾'}
                            </button>
                          </td>
                        </tr>
                        {open && (
                          <tr id={listId}>
                            <td colSpan={2}>
                              <ul style={{ margin: 0, paddingLeft: 18 }}>
                                {(w.clients ?? []).map((c) => (
                                  <li key={c.client_id}>
                                    <Link href={`/clients/${c.client_id}`}>{c.toko || c.client_id}</Link>{' '}
                                    <span className="muted" style={{ fontSize: 12 }}>{c.client_id}</span>
                                  </li>
                                ))}
                              </ul>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {canManage && (
        <section className="card">
          <div className="cardHeader">
            <h2>Reassign AM</h2>
          </div>
          <p className="muted" style={{ fontSize: 13 }}>
            Pindahkan klien yang sudah punya AM ke AM lain. Alasan wajib diisi.
          </p>
          <form className="form" onSubmit={handleReassign}>
            {reError && <div className="alert alertError" role="alert">{reError}</div>}
            {reMessage && <div className="alert alertSuccess" role="status">{reMessage}</div>}
            <div className="formRow">
              <div className="field">
                <label htmlFor="re-client">Client ID</label>
                <input
                  id="re-client"
                  required
                  placeholder="CLI-YYYYMM-NNNN"
                  value={reClient}
                  onChange={(e) => setReClient(e.target.value)}
                />
              </div>
              <EmployeePicker
                id="re-am"
                label="AM / CRO Tujuan"
                required
                employees={amCandidates}
                loading={amLoading}
                error={amError}
                value={reAm}
                onChange={setReAm}
                hint={(e) => workloadHint(e.employee_id)}
                note={amPickerNote}
                emptyHint={
                  'Belum ada karyawan Account/staff yang aktif untuk dijadikan AM tujuan. Impor ' +
                  'karyawannya di Admin › Karyawan, lalu petakan jabatan HRIS-nya (Account Manager, ' +
                  'CRO, dst.) ke Account/staff di Admin › Role Mapping.'
                }
              />
            </div>
            <div className="field">
              <label htmlFor="re-reason">Alasan</label>
              <input id="re-reason" required value={reReason} onChange={(e) => setReReason(e.target.value)} />
            </div>
            <div>
              <button
                type="submit"
                className="btn btnPrimary"
                disabled={reSubmitting || reAm === '' || reClient.trim() === ''}
              >
                {reSubmitting ? 'Memproses...' : 'Reassign AM'}
              </button>
            </div>
          </form>
        </section>
      )}

      {SHOW_LEGACY_STR_QUEUE && (
      <section className="card">
        <div className="cardHeader">
          <h2>Strategy &amp; Plan</h2>
          <div className="row" style={{ gap: 8 }}>
            <button
              type="button"
              className={`btn btnSm ${strategyFilter === 'all' ? 'btnPrimary' : 'btnSecondary'}`}
              onClick={() => setStrategyFilter('all')}
            >
              Semua
            </button>
            <button
              type="button"
              className={`btn btnSm ${strategyFilter === 'inbox' ? 'btnPrimary' : 'btnSecondary'}`}
              onClick={() => setStrategyFilter('inbox')}
            >
              Menunggu Persetujuan
            </button>
          </div>
        </div>
        <p className="muted" style={{ fontSize: 13 }}>
          Jalur lama (<code>STR-</code>, M6 §4) — belum dipensiunkan (lihat <code>docs/DECISIONS.md</code>).
          Untuk Strategi <code>STRG-</code> (form Section A→J, M6A), lihat bagian{' '}
          <strong>Strategi (STRG-)</strong> di bawah.
        </p>
        {strategiesLoading && <p className="muted">Memuat...</p>}
        {strategiesError && <div className="alert alertError" role="alert">{strategiesError}</div>}
        {!strategiesLoading && !strategiesError && visibleStrategies && visibleStrategies.length === 0 && (
          <div className="emptyState">
            {strategyFilter === 'inbox'
              ? 'Tidak ada Strategy & Plan yang menunggu persetujuan.'
              : 'Belum ada Strategy & Plan yang terlihat untuk peran Anda.'}
          </div>
        )}
        {!strategiesLoading && !strategiesError && visibleStrategies && visibleStrategies.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Strategy ID</th>
                  <th>Service</th>
                  <th>Objective</th>
                  <th>Timeline</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {visibleStrategies.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <Link href={`/account/strategies/${s.id}`}>{s.id}</Link>
                    </td>
                    <td>
                      <Link href={`/account/services/${encodeURIComponent(s.service_id)}`}>{s.service_id}</Link>
                    </td>
                    <td>{s.objective || '—'}</td>
                    <td>
                      {s.timeline_start || '—'} &rarr; {s.timeline_end || '—'}
                    </td>
                    <td><StatusBadge status={s.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      )}

      {/* M6A — the STRG- queue (owner QA 2026-08-26). SPV/Head of Account
          approves a submitted version from `/account/strategi/{id}`, but until
          this section existed the only way to reach one was already knowing its
          ID: nothing on this page listed `Diajukan` STRG- versions. */}
      <section className="card">
        <div className="cardHeader">
          <h2>Strategi (STRG-)</h2>
          <div className="row" style={{ gap: 8 }}>
            <button
              type="button"
              className={`btn btnSm ${strategiQueueFilter === 'all' ? 'btnPrimary' : 'btnSecondary'}`}
              onClick={() => setStrategiQueueFilter('all')}
            >
              Semua
            </button>
            <button
              type="button"
              className={`btn btnSm ${strategiQueueFilter === 'inbox' ? 'btnPrimary' : 'btnSecondary'}`}
              onClick={() => setStrategiQueueFilter('inbox')}
            >
              Menunggu Persetujuan
            </button>
          </div>
        </div>
        <p className="muted" style={{ fontSize: 13 }}>
          Form Section A→J (M6A). AM mengajukan &rarr; status <code>Diajukan</code> &rarr; SPV / Head of
          Account membuka baris di bawah untuk menyetujui atau mengembalikan.
        </p>
        {strategiQueueLoading && <p className="muted">Memuat...</p>}
        {strategiQueueError && <div className="alert alertError" role="alert">{strategiQueueError}</div>}
        {!strategiQueueLoading && !strategiQueueError && visibleStrategiQueue && visibleStrategiQueue.length === 0 && (
          <div className="emptyState">
            {strategiQueueFilter === 'inbox'
              ? 'Tidak ada Strategi (STRG-) yang menunggu persetujuan.'
              : 'Belum ada Strategi (STRG-) yang terlihat untuk peran Anda.'}
          </div>
        )}
        {!strategiQueueLoading && !strategiQueueError && visibleStrategiQueue && visibleStrategiQueue.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Strategi ID</th>
                  <th>Klien</th>
                  <th>Growth Thesis</th>
                  <th>Timeline</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {visibleStrategiQueue.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <Link href={`/account/strategi/${encodeURIComponent(s.id)}`}>{s.id}</Link>
                    </td>
                    <td>
                      <Link href={`/clients/${encodeURIComponent(s.client_id)}`}>{s.client_toko}</Link>
                    </td>
                    <td>{s.growth_thesis || '—'}</td>
                    <td>
                      {s.tanggal_mulai_kontrak} &rarr; {s.tanggal_akhir_kontrak}
                    </td>
                    <td><StatusBadge status={s.status} /></td>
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
