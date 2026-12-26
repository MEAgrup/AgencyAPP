'use client';

import {
  use,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from 'react';
import Link from 'next/link';
import { api, errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { formatIDR } from '@/lib/money';
import { PLATFORM_OPTIONS } from '@/lib/clients';
import { punyaTenor, tenorDefault, tenorOptions } from '@/lib/msl';
import type { MasterService } from '@/lib/types';
import {
  MAX_SERVICES,
  PAYMENT_SCHEMES,
  closeAttempt,
  getAttempt,
  getExistingClientLead,
  startExistingClientStore,
  type AttemptDetail,
  type ExistingClientLeadDetail,
  type ProposalLineInput,
  type ServiceSelection,
} from '@/lib/sales';
import StatusBadge from '@/components/StatusBadge';

const S_AUTO = 'Negotiation - Auto Approved';
const S_APPROVED = 'Negotiation - Approved';
const SCHEME_TERMIN = '[Termin (Cicilan)]';
const SCHEME_BELAKANG = '[Bayar di Belakang]';

function todayISO() {
  return new Date().toISOString().slice(0, 10);
}

interface ServiceRowState {
  master_service_id: string;
  quantity: string;
  amount: string;
  durasi_bulan: string;
  proposed_price: string;
}

const emptyServiceRow = (): ServiceRowState => ({
  master_service_id: '',
  quantity: '1',
  amount: '',
  durasi_bulan: '',
  proposed_price: '',
});

interface AllocRow {
  salesperson_id: string;
  percent: string;
}

interface InstRow {
  amount: string;
  due_date: string;
}

export default function RegistrasiClosingTokoBaruPage({
  params,
}: {
  params: Promise<{ leadId: string }>;
}) {
  const { leadId } = use(params);
  const { employee, role } = useAuth();

  const canWrite = useMemo(() => {
    if (!role) return false;
    return Boolean(
      role.director ||
        (role.division ?? '').toLowerCase() === 'sales',
    );
  }, [role]);

  const [lead, setLead] = useState<ExistingClientLeadDetail | null>(null);
  const [msvcs, setMsvcs] = useState<MasterService[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Active stage: 1 = Informasi Klien & Negosiasi, 2 = Closing Form
  const [stage, setStage] = useState<1 | 2>(1);

  // Stage 1 fields
  const [namaPic, setNamaPic] = useState('');
  const [namaToko, setNamaToko] = useState('');
  const [kota, setKota] = useState('');
  const [kategori, setKategori] = useState('');
  const [linkToko, setLinkToko] = useState('');
  const [platform, setPlatform] = useState('');
  const [gmvBaseline, setGmvBaseline] = useState('0');
  const [informasiPendukung, setInformasiPendukung] = useState('');
  const [serviceRows, setServiceRows] = useState<ServiceRowState[]>([emptyServiceRow()]);
  const [noNegotiation, setNoNegotiation] = useState<boolean>(true);
  const [alasanNego, setAlasanNego] = useState('');
  const [stage1Busy, setStage1Busy] = useState(false);
  const [stage1Error, setStage1Error] = useState<string | null>(null);
  const [pendingNegoNotice, setPendingNegoNotice] = useState<{
    attemptId: string;
    toko: string;
  } | null>(null);

  // Stage 2 state (loaded from created or resumed attempt)
  const [activeAttempt, setActiveAttempt] = useState<AttemptDetail | null>(null);
  const [paymentScheme, setPaymentScheme] = useState<string>(PAYMENT_SCHEMES[0]);
  const [durasiOverride, setDurasiOverride] = useState('');
  const [alasanOverride, setAlasanOverride] = useState('');
  const [targetGmv, setTargetGmv] = useState('0');
  const [linkKontrak, setLinkKontrak] = useState('');
  const [managedSince, setManagedSince] = useState('');
  const [includePpn, setIncludePpn] = useState(false);
  const [allocs, setAllocs] = useState<AllocRow[]>([{ salesperson_id: '', percent: '100' }]);
  const [installments, setInstallments] = useState<InstRow[]>([{ amount: '', due_date: '' }]);
  const [catatanClosing, setCatatanClosing] = useState('');
  const [stage2Busy, setStage2Busy] = useState(false);
  const [stage2Error, setStage2Error] = useState<string | null>(null);
  const [closedResult, setClosedResult] = useState<{
    clientId: string;
    transactionId: string;
    toko: string;
  } | null>(null);

  // Prefill primary salesperson from signed-in actor
  useEffect(() => {
    if (!employee?.employee_id) return;
    setAllocs((prev) => {
      if (prev.length === 1 && prev[0].salesperson_id === '') {
        return [{ salesperson_id: employee.employee_id, percent: '100' }];
      }
      return prev;
    });
  }, [employee?.employee_id]);

  const loadLead = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const detail = await getExistingClientLead(leadId);
      setLead(detail);
    } catch (err) {
      setLoadError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [leadId]);

  useEffect(() => {
    loadLead();
  }, [loadLead]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.get<{ data: MasterService[] }>(
          `/master-services?effective_at=${todayISO()}&sellable=1`,
        );
        if (!cancelled) setMsvcs(res.data.filter((s) => s.active));
      } catch {
        if (!cancelled) setMsvcs([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const byId = useMemo(() => {
    const m = new Map<string, MasterService>();
    msvcs.forEach((s) => m.set(s.id, s));
    return m;
  }, [msvcs]);

  function updateServiceRow(idx: number, patch: Partial<ServiceRowState>) {
    setServiceRows((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const next = { ...row, ...patch };
        if (patch.master_service_id !== undefined) {
          const ms = byId.get(patch.master_service_id);
          if (ms) {
            next.durasi_bulan = punyaTenor(ms) ? String(tenorDefault(ms) ?? '') : '';
            next.proposed_price = ms.standard_price ?? '';
          } else {
            next.durasi_bulan = '';
            next.proposed_price = '';
          }
        }
        return next;
      }),
    );
  }

  async function openStage2ForAttempt(attemptId: string) {
    setStage1Error(null);
    setStage2Error(null);
    try {
      const detail = await getAttempt(attemptId);
      setActiveAttempt(detail);
      setStage(2);
    } catch (err) {
      setStage1Error(errorMessage(err));
    }
  }

  async function onSubmitStage1(e: FormEvent) {
    e.preventDefault();
    if (!canWrite) return;
    setStage1Busy(true);
    setStage1Error(null);
    setPendingNegoNotice(null);
    try {
      const services: ServiceSelection[] = serviceRows
        .filter((r) => r.master_service_id.trim() !== '')
        .map((r) => {
          const ms = byId.get(r.master_service_id);
          const sel: ServiceSelection = {
            master_service_id: r.master_service_id,
            platform: platform || undefined,
          };
          if (ms?.pricing_mode === 'passthrough') {
            sel.amount = r.amount.trim();
          } else {
            sel.quantity = Math.max(1, Number.parseInt(r.quantity || '1', 10) || 1);
          }
          if (r.durasi_bulan.trim() !== '') {
            sel.durasi_bulan = Number.parseInt(r.durasi_bulan, 10);
          }
          return sel;
        });

      let proposalLines: ProposalLineInput[] | undefined;
      if (!noNegotiation) {
        proposalLines = serviceRows
          .filter((r) => r.master_service_id.trim() !== '')
          .map((r) => {
            const ms = byId.get(r.master_service_id);
            const line: ProposalLineInput = {
              master_service_id: r.master_service_id,
              proposed_price: r.proposed_price.trim(),
              commission_rule: ms?.commission_rule ?? '',
              platform: platform || undefined,
            };
            if (ms?.pricing_mode === 'passthrough') {
              line.amount = r.amount.trim();
            } else {
              line.quantity = Math.max(1, Number.parseInt(r.quantity || '1', 10) || 1);
            }
            if (r.durasi_bulan.trim() !== '') {
              line.durasi_bulan = Number.parseInt(r.durasi_bulan, 10);
            }
            return line;
          });
      }

      const res = await startExistingClientStore(leadId, {
        nama_pic: namaPic.trim(),
        toko: namaToko.trim(),
        kota: kota.trim(),
        kategori: kategori.trim(),
        link_toko: linkToko.trim(),
        platform: platform.trim(),
        store_link: linkToko.trim(),
        gmv_baseline: gmvBaseline.trim() || '0',
        informasi_pendukung: informasiPendukung.trim() || undefined,
        services,
        no_negotiation: noNegotiation,
        proposal_lines: proposalLines,
        alasan_nego: !noNegotiation ? alasanNego.trim() || undefined : undefined,
      });

      if (res.status === S_AUTO) {
        await openStage2ForAttempt(res.attempt_id);
      } else {
        setPendingNegoNotice({ attemptId: res.attempt_id, toko: namaToko.trim() });
        await loadLead();
      }
    } catch (err) {
      setStage1Error(errorMessage(err));
    } finally {
      setStage1Busy(false);
    }
  }

  const latestProposal = useMemo(() => {
    if (!activeAttempt || activeAttempt.proposals.length === 0) return null;
    return activeAttempt.proposals[activeAttempt.proposals.length - 1];
  }, [activeAttempt]);

  const proposalTotal = useMemo(() => {
    if (!latestProposal) return 0;
    return latestProposal.lines.reduce(
      (sum, l) => sum + (Number.parseFloat(l.proposed_price) || 0),
      0,
    );
  }, [latestProposal]);

  const totalAllocPct = useMemo(
    () => allocs.reduce((s, a) => s + (Number.parseFloat(a.percent) || 0), 0),
    [allocs],
  );

  const needsSchedule = paymentScheme === SCHEME_TERMIN || paymentScheme === SCHEME_BELAKANG;

  async function onSubmitClosing(e: FormEvent) {
    e.preventDefault();
    if (!canWrite || !activeAttempt) return;
    setStage2Busy(true);
    setStage2Error(null);
    try {
      const primaryId = (allocs[0]?.salesperson_id ?? employee?.employee_id ?? '').trim();
      const allocations = allocs
        .filter((a) => a.salesperson_id.trim() !== '')
        .map((a) => ({
          salesperson_id: a.salesperson_id.trim(),
          basis_points: Math.round((Number.parseFloat(a.percent) || 0) * 100),
        }));

      const durasiTrim = durasiOverride.trim();
      const res = await closeAttempt(activeAttempt.attempt.id, {
        parties: {
          primary_salesperson_id: primaryId,
          allocations,
        },
        payment_scheme: paymentScheme,
        installments: needsSchedule
          ? installments.map((inst) => ({
              amount: inst.amount.trim(),
              due_date: inst.due_date.trim(),
            }))
          : [],
        managed_since: managedSince.trim() || undefined,
        durasi_bulan_override: durasiTrim !== '' ? Number.parseInt(durasiTrim, 10) : undefined,
        alasan_override: durasiTrim !== '' ? alasanOverride.trim() : undefined,
        target_gmv: targetGmv.trim() || '0',
        include_ppn: includePpn,
        contract_attachment: linkKontrak.trim(),
        catatan_closing: catatanClosing.trim(),
      });

      setClosedResult({
        clientId: res.client_id,
        transactionId: res.transaction_id,
        toko: activeAttempt.qualified_form?.toko ?? namaToko,
      });
      await loadLead();
    } catch (err) {
      setStage2Error(errorMessage(err));
    } finally {
      setStage2Busy(false);
    }
  }

  if (loading) {
    return <p className="muted">Memuat data klien existing…</p>;
  }

  if (loadError || !lead) {
    return (
      <div>
        <Link href="/sales/klien-existing" style={{ color: 'var(--emerald, #1b6b46)' }}>
          ← Kembali ke daftar klien
        </Link>
        <div className="alert alertError" style={{ marginTop: 14 }}>
          {loadError ?? 'Lead tidak ditemukan.'}
        </div>
      </div>
    );
  }

  const storesSummary =
    lead.stores.length > 0
      ? lead.stores.map((s) => `${s.toko} (${s.sales_pic_name})`).join(', ')
      : '—';

  return (
    <div>
      <div style={{ marginBottom: 14 }}>
        <Link
          href="/sales/klien-existing"
          style={{
            fontSize: 13,
            color: 'var(--emerald, #1b6b46)',
            textDecoration: 'underline',
          }}
        >
          ← Kembali ke daftar klien
        </Link>
      </div>

      <div style={{ marginBottom: 18 }}>
        <h1 style={{ margin: '0 0 6px', fontSize: 26, fontWeight: 700 }}>
          Registrasi &amp; Closing Toko Baru
        </h1>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>
          {lead.id} · {lead.lead_name} · {lead.phone_number} · Toko terdaftar: {storesSummary}
        </p>
      </div>

      {/* Step pills matching OD mockup */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 18, flexWrap: 'wrap' }}>
        <button
          type="button"
          onClick={() => !closedResult && setStage(1)}
          style={{
            padding: '8px 16px',
            borderRadius: 999,
            border: 'none',
            fontWeight: 600,
            fontSize: 13,
            cursor: closedResult ? 'default' : 'pointer',
            background: stage === 1 ? 'var(--emerald, #1b6b46)' : '#e7f3ec',
            color: stage === 1 ? '#ffffff' : '#1b6b46',
          }}
        >
          1. Informasi Klien &amp; Negosiasi
        </button>
        <button
          type="button"
          onClick={() => activeAttempt && !closedResult && setStage(2)}
          disabled={!activeAttempt || Boolean(closedResult)}
          style={{
            padding: '8px 16px',
            borderRadius: 999,
            border: 'none',
            fontWeight: 600,
            fontSize: 13,
            cursor: activeAttempt && !closedResult ? 'pointer' : 'not-allowed',
            background: stage === 2 ? 'var(--emerald, #1b6b46)' : '#e7f3ec',
            color: stage === 2 ? '#ffffff' : '#1b6b46',
            opacity: activeAttempt || stage === 2 ? 1 : 0.75,
          }}
        >
          2. Closing Form
        </button>
      </div>

      {!canWrite && (
        <div className="alert" style={{ marginBottom: 16 }}>
          Akun Anda hanya memiliki akses baca. Registrasi dan closing toko baru dilakukan oleh tim Sales atau Direktur.
        </div>
      )}

      {/* Resume in-progress existing-client-store attempts (e.g. after negotiation approval) */}
      {!closedResult && lead.open_store_attempts.length > 0 && stage === 1 && (
        <section className="card" style={{ marginBottom: 16 }}>
          <h2 style={{ margin: '0 0 10px', fontSize: 15, fontWeight: 700 }}>
            Pengajuan Toko Baru yang Sedang Berjalan
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {lead.open_store_attempts.map((a) => {
              const closable = a.status === S_AUTO || a.status === S_APPROVED;
              return (
                <div
                  key={a.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    padding: '10px 12px',
                    border: '1px solid var(--border, #e5e7eb)',
                    borderRadius: 8,
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <strong>{a.toko}</strong>{' '}
                    <span className="muted" style={{ fontSize: 12 }}>
                      ({a.id} · Sales: {a.owner_name})
                    </span>
                    <div style={{ marginTop: 4 }}>
                      <StatusBadge status={a.status} />
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    {closable && canWrite && (
                      <button
                        type="button"
                        className="btn btnPrimary btnSm"
                        onClick={() => openStage2ForAttempt(a.id)}
                      >
                        Lanjut ke Closing Form
                      </button>
                    )}
                    <Link href={`/sales/${encodeURIComponent(a.id)}`} className="btn btnGhost btnSm">
                      Lihat Detail
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {pendingNegoNotice && (
        <div className="alert alertSuccess" style={{ marginBottom: 16 }}>
          Pengajuan negosiasi untuk toko <strong>{pendingNegoNotice.toko}</strong> ({pendingNegoNotice.attemptId}) sudah dikirim ke atasan Sales untuk persetujuan. Setelah disetujui, Anda dapat langsung melanjutkan ke Tahap 2 Closing Form dari halaman ini atau lewat{' '}
          <Link href={`/sales/${encodeURIComponent(pendingNegoNotice.attemptId)}`} style={{ textDecoration: 'underline' }}>
            detail prospek
          </Link>
          .
        </div>
      )}

      {closedResult ? (
        <section className="card">
          <div className="alert alertSuccess" style={{ marginBottom: 16 }}>
            Closing toko baru <strong>{closedResult.toko}</strong> berhasil diajukan! Transaksi masuk ke antrean verifikasi Finance dan setelah disetujui akan diteruskan ke Antrean Intake Account.
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, marginBottom: 18 }}>
            <div>
              <div className="muted" style={{ fontSize: 12 }}>Lead ID (tetap)</div>
              <strong>{lead.id}</strong>
            </div>
            <div>
              <div className="muted" style={{ fontSize: 12 }}>Client ID Baru</div>
              <Link href={`/clients/${encodeURIComponent(closedResult.clientId)}`} style={{ fontWeight: 700, color: 'var(--emerald, #1b6b46)', textDecoration: 'underline' }}>
                {closedResult.clientId}
              </Link>
            </div>
            <div>
              <div className="muted" style={{ fontSize: 12 }}>Transaction ID Baru</div>
              <strong>{closedResult.transactionId}</strong>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <Link href={`/clients/${encodeURIComponent(closedResult.clientId)}`} className="btn btnPrimary">
              Buka Detail Klien
            </Link>
            <Link href="/sales/klien-existing" className="btn btnGhost">
              Kembali ke Daftar Klien Existing
            </Link>
          </div>
        </section>
      ) : stage === 1 ? (
        <form onSubmit={onSubmitStage1}>
          {stage1Error && (
            <div className="alert alertError" style={{ marginBottom: 14 }}>
              {stage1Error}
            </div>
          )}

          <section className="card" style={{ marginBottom: 16 }}>
            <h2 style={{ margin: '0 0 14px', fontSize: 17, fontWeight: 700 }}>
              Informasi Toko Baru
            </h2>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: 14,
              }}
            >
              <div className="field">
                <label htmlFor="s1-pic">Nama PIC</label>
                <input
                  id="s1-pic"
                  required
                  value={namaPic}
                  onChange={(e) => setNamaPic(e.target.value)}
                  disabled={!canWrite || stage1Busy}
                />
              </div>

              <div className="field">
                <label htmlFor="s1-toko">Nama Toko</label>
                <input
                  id="s1-toko"
                  required
                  value={namaToko}
                  onChange={(e) => setNamaToko(e.target.value)}
                  disabled={!canWrite || stage1Busy}
                />
              </div>

              <div className="field">
                <label htmlFor="s1-kota">Kota</label>
                <input
                  id="s1-kota"
                  required
                  value={kota}
                  onChange={(e) => setKota(e.target.value)}
                  disabled={!canWrite || stage1Busy}
                />
              </div>

              <div className="field">
                <label htmlFor="s1-kategori">Kategori Bisnis</label>
                <input
                  id="s1-kategori"
                  required
                  value={kategori}
                  onChange={(e) => setKategori(e.target.value)}
                  disabled={!canWrite || stage1Busy}
                />
              </div>

              <div className="field">
                <label htmlFor="s1-link">Link Toko</label>
                <input
                  id="s1-link"
                  required
                  placeholder="https://"
                  value={linkToko}
                  onChange={(e) => setLinkToko(e.target.value)}
                  disabled={!canWrite || stage1Busy}
                />
              </div>

              <div className="field">
                <label htmlFor="s1-platform">Platform</label>
                <select
                  id="s1-platform"
                  required
                  value={platform}
                  onChange={(e) => setPlatform(e.target.value)}
                  disabled={!canWrite || stage1Busy}
                >
                  <option value="">Pilih platform</option>
                  {PLATFORM_OPTIONS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="s1-gmv">GMV Saat Ini (Rp)</label>
                <input
                  id="s1-gmv"
                  type="text"
                  inputMode="numeric"
                  required
                  value={gmvBaseline}
                  onChange={(e) => setGmvBaseline(e.target.value)}
                  disabled={!canWrite || stage1Busy}
                />
              </div>
            </div>

            <div className="field" style={{ marginTop: 10 }}>
              <label>Jasa yang Ditawarkan</label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {serviceRows.map((row, idx) => {
                  const ms = byId.get(row.master_service_id);
                  const opts = ms ? tenorOptions(ms) : [];
                  return (
                    <div
                      key={idx}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'minmax(220px, 2fr) minmax(90px, 0.7fr) minmax(140px, 1fr) auto',
                        gap: 10,
                        alignItems: 'center',
                      }}
                    >
                      <select
                        aria-label={`Jasa ${idx + 1}`}
                        required
                        value={row.master_service_id}
                        onChange={(e) => updateServiceRow(idx, { master_service_id: e.target.value })}
                        disabled={!canWrite || stage1Busy}
                      >
                        <option value="">Pilih jasa</option>
                        {msvcs.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.name} ({formatIDR(s.standard_price)})
                          </option>
                        ))}
                      </select>

                      {ms?.pricing_mode === 'passthrough' ? (
                        <input
                          aria-label={`Nominal jasa ${idx + 1}`}
                          type="text"
                          inputMode="numeric"
                          placeholder="Nominal Rp"
                          required
                          value={row.amount}
                          onChange={(e) => updateServiceRow(idx, { amount: e.target.value })}
                          disabled={!canWrite || stage1Busy}
                        />
                      ) : (
                        <input
                          aria-label={`Qty jasa ${idx + 1}`}
                          type="number"
                          min={1}
                          value={row.quantity}
                          onChange={(e) => updateServiceRow(idx, { quantity: e.target.value })}
                          disabled={!canWrite || stage1Busy}
                        />
                      )}

                      {opts.length > 0 ? (
                        <select
                          aria-label={`Tenor jasa ${idx + 1}`}
                          value={row.durasi_bulan}
                          onChange={(e) => updateServiceRow(idx, { durasi_bulan: e.target.value })}
                          disabled={!canWrite || stage1Busy}
                        >
                          {opts.map((opt) => (
                            <option key={opt.durasi_bulan} value={String(opt.durasi_bulan)}>
                              {opt.durasi_bulan} bulan — {formatIDR(opt.harga)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <span className="muted" style={{ fontSize: 12 }}>
                          {ms ? formatIDR(ms.standard_price) : ''}
                        </span>
                      )}

                      {serviceRows.length > 1 && (
                        <button
                          type="button"
                          className="btn btnGhost btnSm"
                          onClick={() =>
                            setServiceRows((prev) => prev.filter((_, i) => i !== idx))
                          }
                          disabled={!canWrite || stage1Busy}
                        >
                          Hapus
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
              {serviceRows.length < MAX_SERVICES && canWrite && (
                <button
                  type="button"
                  className="btn btnGhost btnSm"
                  style={{ marginTop: 8 }}
                  onClick={() => setServiceRows((prev) => [...prev, emptyServiceRow()])}
                  disabled={stage1Busy}
                >
                  + Tambah Jasa
                </button>
              )}
            </div>

            <div className="field" style={{ marginTop: 12 }}>
              <label htmlFor="s1-info">Informasi Pendukung</label>
              <textarea
                id="s1-info"
                rows={3}
                placeholder="Info tambahan untuk kualifikasi"
                value={informasiPendukung}
                onChange={(e) => setInformasiPendukung(e.target.value)}
                disabled={!canWrite || stage1Busy}
              />
            </div>
          </section>

          <section className="card">
            <h2 style={{ margin: '0 0 14px', fontSize: 17, fontWeight: 700 }}>
              Skema Negosiasi
            </h2>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))',
                gap: 12,
                marginBottom: 16,
              }}
            >
              <label
                style={{
                  display: 'block',
                  padding: 14,
                  borderRadius: 10,
                  border: !noNegotiation
                    ? '2px solid var(--emerald, #1b6b46)'
                    : '1px solid var(--border, #d1d5db)',
                  cursor: 'pointer',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                  <input
                    type="radio"
                    name="skema-nego"
                    checked={!noNegotiation}
                    onChange={() => setNoNegotiation(false)}
                    disabled={!canWrite || stage1Busy}
                  />
                  Negotiation Required
                </div>
                <p className="muted" style={{ margin: '6px 0 0 22px', fontSize: 13 }}>
                  Klien masih perlu negosiasi sebelum closing.
                </p>
              </label>

              <label
                style={{
                  display: 'block',
                  padding: 14,
                  borderRadius: 10,
                  border: noNegotiation
                    ? '2px solid var(--emerald, #1b6b46)'
                    : '1px solid var(--border, #d1d5db)',
                  cursor: 'pointer',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                  <input
                    type="radio"
                    name="skema-nego"
                    checked={noNegotiation}
                    onChange={() => setNoNegotiation(true)}
                    disabled={!canWrite || stage1Busy}
                  />
                  No Negotiation Required
                </div>
                <p className="muted" style={{ margin: '6px 0 0 22px', fontSize: 13 }}>
                  Langsung lanjut ke closing.
                </p>
              </label>
            </div>

            {!noNegotiation && (
              <div
                style={{
                  padding: 14,
                  borderRadius: 8,
                  background: '#f9fafb',
                  border: '1px solid var(--border, #e5e7eb)',
                  marginBottom: 16,
                }}
              >
                <div style={{ fontWeight: 600, fontSize: 14, marginBottom: 10 }}>
                  Detail Harga Negosiasi
                </div>
                {serviceRows.map((row, idx) => {
                  const ms = byId.get(row.master_service_id);
                  if (!ms) return null;
                  return (
                    <div
                      key={idx}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1.5fr 1fr',
                        gap: 10,
                        alignItems: 'center',
                        marginBottom: 8,
                      }}
                    >
                      <span style={{ fontSize: 13 }}>{ms.name}</span>
                      <input
                        aria-label={`Harga negosiasi ${ms.name}`}
                        type="text"
                        inputMode="numeric"
                        placeholder="Harga diajukan (Rp)"
                        value={row.proposed_price}
                        onChange={(e) =>
                          updateServiceRow(idx, { proposed_price: e.target.value })
                        }
                        disabled={!canWrite || stage1Busy}
                      />
                    </div>
                  );
                })}
                <div className="field" style={{ marginTop: 10, marginBottom: 0 }}>
                  <label htmlFor="s1-alasan-nego">
                    Alasan Negosiasi (wajib bila ada harga custom)
                  </label>
                  <textarea
                    id="s1-alasan-nego"
                    rows={2}
                    placeholder="Cantumkan harga awal, harga setelah nego, dan alasannya"
                    value={alasanNego}
                    onChange={(e) => setAlasanNego(e.target.value)}
                    disabled={!canWrite || stage1Busy}
                  />
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="submit"
                className="btn btnPrimary"
                disabled={!canWrite || stage1Busy}
              >
                {stage1Busy
                  ? 'Memproses…'
                  : noNegotiation
                    ? 'Lanjut ke Closing Form'
                    : 'Ajukan Negosiasi'}
              </button>
            </div>
          </section>
        </form>
      ) : (
        /* STAGE 2: Closing Form matching OD mockup */
        <form onSubmit={onSubmitClosing}>
          {stage2Error && (
            <div className="alert alertError" style={{ marginBottom: 14 }}>
              {stage2Error}
            </div>
          )}

          {/* Ringkasan Transaksi card */}
          <section className="card" style={{ marginBottom: 16 }}>
            <h2 style={{ margin: '0 0 10px', fontSize: 17, fontWeight: 700 }}>
              Ringkasan Transaksi · {activeAttempt?.qualified_form?.toko ?? namaToko}
            </h2>
            {latestProposal ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {latestProposal.lines.map((l, i) => (
                  <div
                    key={`${l.master_service_id}-${i}`}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      fontSize: 14,
                    }}
                  >
                    <span>{l.name}</span>
                    <strong>{formatIDR(l.proposed_price)}</strong>
                  </div>
                ))}
                {latestProposal.lines.length > 1 && (
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      borderTop: '1px solid var(--border, #e5e7eb)',
                      paddingTop: 8,
                      marginTop: 4,
                      fontWeight: 700,
                    }}
                  >
                    <span>Total</span>
                    <span>{formatIDR(proposalTotal.toFixed(2))}</span>
                  </div>
                )}
              </div>
            ) : (
              <p className="muted" style={{ margin: 0 }}>
                Tidak ada baris layanan.
              </p>
            )}
          </section>

          <section className="card">
            <h2 style={{ margin: '0 0 14px', fontSize: 17, fontWeight: 700 }}>
              Closing Form
            </h2>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: 14,
              }}
            >
              <div className="field">
                <label htmlFor="s2-scheme">Skema Pembayaran</label>
                <select
                  id="s2-scheme"
                  value={paymentScheme}
                  onChange={(e) => setPaymentScheme(e.target.value)}
                  disabled={!canWrite || stage2Busy}
                >
                  {PAYMENT_SCHEMES.map((sc) => (
                    <option key={sc} value={sc}>
                      {sc}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="s2-durasi">Durasi Kerja Sama (bulan)</label>
                <input
                  id="s2-durasi"
                  type="number"
                  min={1}
                  max={36}
                  placeholder="ikuti katalog"
                  value={durasiOverride}
                  onChange={(e) => setDurasiOverride(e.target.value)}
                  disabled={!canWrite || stage2Busy}
                />
              </div>

              <div className="field">
                <label htmlFor="s2-target-gmv">Target GMV (Rp)</label>
                <input
                  id="s2-target-gmv"
                  type="text"
                  inputMode="numeric"
                  value={targetGmv}
                  onChange={(e) => setTargetGmv(e.target.value)}
                  disabled={!canWrite || stage2Busy}
                />
              </div>
            </div>

            {durasiOverride.trim() !== '' && (
              <div className="field" style={{ marginTop: 10 }}>
                <label htmlFor="s2-alasan-durasi">
                  Alasan Perubahan Durasi (wajib bila mengubah durasi katalog)
                </label>
                <input
                  id="s2-alasan-durasi"
                  required
                  value={alasanOverride}
                  onChange={(e) => setAlasanOverride(e.target.value)}
                  disabled={!canWrite || stage2Busy}
                />
              </div>
            )}

            {needsSchedule && (
              <div className="field" style={{ marginTop: 12 }}>
                <label>Jadwal Pembayaran / Termin</label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {installments.map((inst, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 1fr auto',
                        gap: 10,
                        alignItems: 'center',
                      }}
                    >
                      <input
                        aria-label={`Nominal termin ${idx + 1}`}
                        type="text"
                        inputMode="numeric"
                        placeholder="Nominal (Rp)"
                        required
                        value={inst.amount}
                        onChange={(e) =>
                          setInstallments((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, amount: e.target.value } : r)),
                          )
                        }
                        disabled={!canWrite || stage2Busy}
                      />
                      <input
                        aria-label={`Jatuh tempo termin ${idx + 1}`}
                        type="date"
                        required
                        value={inst.due_date}
                        onChange={(e) =>
                          setInstallments((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, due_date: e.target.value } : r)),
                          )
                        }
                        disabled={!canWrite || stage2Busy}
                      />
                      {installments.length > 1 && (
                        <button
                          type="button"
                          className="btn btnGhost btnSm"
                          onClick={() =>
                            setInstallments((prev) => prev.filter((_, i) => i !== idx))
                          }
                        >
                          Hapus
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  className="btn btnGhost btnSm"
                  style={{ marginTop: 8 }}
                  onClick={() =>
                    setInstallments((prev) => [...prev, { amount: '', due_date: '' }])
                  }
                >
                  + Tambah Termin
                </button>
              </div>
            )}

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                gap: 14,
                marginTop: 12,
              }}
            >
              <div className="field">
                <label htmlFor="s2-kontrak">Link Kontrak</label>
                <input
                  id="s2-kontrak"
                  required
                  placeholder="https://"
                  value={linkKontrak}
                  onChange={(e) => setLinkKontrak(e.target.value)}
                  disabled={!canWrite || stage2Busy}
                />
              </div>

              <div className="field">
                <label htmlFor="s2-managed">Managed Since (opsional)</label>
                <input
                  id="s2-managed"
                  type="date"
                  value={managedSince}
                  onChange={(e) => setManagedSince(e.target.value)}
                  disabled={!canWrite || stage2Busy}
                />
              </div>
            </div>

            <div style={{ margin: '12px 0 16px' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={includePpn}
                  onChange={(e) => setIncludePpn(e.target.checked)}
                  disabled={!canWrite || stage2Busy}
                />
                <span>Include PPN (11%)</span>
              </label>
            </div>

            <div style={{ marginBottom: 16 }}>
              <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 8 }}>
                Sales yang Terlibat (Σ harus 100%, maks 5) — Total saat ini: {totalAllocPct}%
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {allocs.map((al, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '1.4fr 1fr auto',
                      gap: 12,
                      alignItems: 'end',
                    }}
                  >
                    <div className="field" style={{ margin: 0 }}>
                      <label>{idx === 0 ? 'Salesperson (Primary)' : `Salesperson #${idx + 1}`}</label>
                      <input
                        required
                        value={al.salesperson_id}
                        onChange={(e) =>
                          setAllocs((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, salesperson_id: e.target.value } : r,
                            ),
                          )
                        }
                        disabled={!canWrite || stage2Busy}
                      />
                    </div>
                    <div className="field" style={{ margin: 0 }}>
                      <label>Persen (%)</label>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        required
                        value={al.percent}
                        onChange={(e) =>
                          setAllocs((prev) =>
                            prev.map((r, i) =>
                              i === idx ? { ...r, percent: e.target.value } : r,
                            ),
                          )
                        }
                        disabled={!canWrite || stage2Busy}
                      />
                    </div>
                    {idx > 0 && (
                      <button
                        type="button"
                        className="btn btnGhost btnSm"
                        onClick={() => setAllocs((prev) => prev.filter((_, i) => i !== idx))}
                        disabled={!canWrite || stage2Busy}
                      >
                        Hapus
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {allocs.length < 5 && canWrite && (
                <button
                  type="button"
                  className="btn btnGhost btnSm"
                  style={{ marginTop: 10 }}
                  onClick={() =>
                    setAllocs((prev) => [...prev, { salesperson_id: '', percent: '0' }])
                  }
                  disabled={stage2Busy}
                >
                  Tambah Salesperson
                </button>
              )}
            </div>

            <div className="field">
              <label htmlFor="s2-catatan">Catatan Closing</label>
              <textarea
                id="s2-catatan"
                rows={3}
                required
                placeholder="Hasil closing atau informasi tambahan"
                value={catatanClosing}
                onChange={(e) => setCatatanClosing(e.target.value)}
                disabled={!canWrite || stage2Busy}
              />
            </div>

            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginTop: 18,
              }}
            >
              <button
                type="button"
                className="btn btnGhost"
                onClick={() => setStage(1)}
                disabled={stage2Busy}
              >
                Kembali
              </button>
              <button
                type="submit"
                className="btn btnPrimary"
                disabled={!canWrite || stage2Busy}
              >
                {stage2Busy ? 'Menyimpan Closing…' : 'Submit Closing'}
              </button>
            </div>
          </section>
        </form>
      )}
    </div>
  );
}
