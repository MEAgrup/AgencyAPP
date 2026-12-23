'use client';

import { use, useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { errorMessage } from '@/lib/api';
import { formatIDR } from '@/lib/money';
import { useAuth } from '@/lib/auth-context';
import {
  CHANGE_TYPE_OPTIONS,
  ENTRY_METHOD_OPTIONS,
  campaignBadgeTone,
  createMetric,
  createOptimization,
  endCampaign,
  getCampaign,
  isRoasTarget,
  launchCampaign,
  linkAsset,
  listMetrics,
  listOptimizations,
  pauseCampaign,
  unlinkAsset,
  type Campaign,
  type MetricEntry,
  type Optimization,
} from '@/lib/ads';
import AssetPicker from '@/components/AssetPicker';
import VideoWinningTable from '@/components/ads/VideoWinningTable';
import { linkRiset } from '@/lib/ads-riset';

function formatDate(value: string | null | undefined) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('id-ID');
}

function formatDateTime(value: string | null | undefined) {
  if (!value) return '—';
  return new Date(value).toLocaleString('id-ID');
}

/** Tanggal hari ini di WIB sebagai YYYY-MM-DD (nilai default & batas atas input tanggal iklan). */
function todayWib(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date());
}

export default function AdCampaignDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { role } = useAuth();

  // Backend sends division capitalized ("Ads"/"Account", module8_ads AdsDivision) —
  // compare case-insensitively. UX-only gate; backend re-checks on every write.
  const canManage = Boolean(
    role &&
      ((role.division.toLowerCase() === 'ads' && (role.level === 'staff' || role.level === 'lead' || role.level === 'spv')) ||
        role.director),
  );
  // Optimization may also be logged by the owning AM (m8 brief §1.11). The campaign
  // payload carries no assigned-AM field to narrow this client-side, so the form is
  // shown to Account division with an explicit owning-AM note (see Optimization Log
  // section); backend remains the final authority and 403s non-owners.
  const isAccountDivision = Boolean(role && role.division.toLowerCase() === 'account');
  const canLogOptimization = canManage || isAccountDivision;

  const [campaign, setCampaign] = useState<Campaign | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [metrics, setMetrics] = useState<MetricEntry[]>([]);
  const [metricsError, setMetricsError] = useState<string | null>(null);
  const [optimizations, setOptimizations] = useState<Optimization[]>([]);
  const [optimizationsError, setOptimizationsError] = useState<string | null>(null);

  // Lifecycle (mutually-exclusive buttons → one error slot + a pending-action tag).
  const [lifecyclePending, setLifecyclePending] = useState<string | null>(null);
  const [lifecycleError, setLifecycleError] = useState<string | null>(null);
  // ADS-PERIODE-IKLAN-AKTUAL — tanggal iklan sungguhan untuk Mulai/Selesai Iklan.
  const [tanggalMulaiIklan, setTanggalMulaiIklan] = useState(todayWib());
  const [tanggalSelesaiIklan, setTanggalSelesaiIklan] = useState(todayWib());

  // Link / unlink creative asset
  const [linkAssetId, setLinkAssetId] = useState('');
  const [linkSubmitting, setLinkSubmitting] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [unlinkPendingId, setUnlinkPendingId] = useState<string | null>(null);
  const [unlinkError, setUnlinkError] = useState<string | null>(null);

  // Metric Entry
  const [mPeriodStart, setMPeriodStart] = useState('');
  const [mPeriodEnd, setMPeriodEnd] = useState('');
  const [mSpend, setMSpend] = useState('');
  const [mGmv, setMGmv] = useState('');
  const [mCtr, setMCtr] = useState('');
  const [mCvr, setMCvr] = useState('');
  const [mClicks, setMClicks] = useState('');
  const [mImpressions, setMImpressions] = useState('');
  const [mConversions, setMConversions] = useState('');
  const [mEntryMethod, setMEntryMethod] = useState<string>(ENTRY_METHOD_OPTIONS[0]);
  const [metricSubmitting, setMetricSubmitting] = useState(false);
  const [metricError, setMetricError] = useState<string | null>(null);
  const [metricMessage, setMetricMessage] = useState<string | null>(null);

  // Optimization Log
  const [oChangeType, setOChangeType] = useState<string>(CHANGE_TYPE_OPTIONS[0]);
  const [oBefore, setOBefore] = useState('');
  const [oAfter, setOAfter] = useState('');
  const [oReason, setOReason] = useState('');
  const [oOldAsset, setOOldAsset] = useState('');
  const [oNewAsset, setONewAsset] = useState('');
  const [optSubmitting, setOptSubmitting] = useState(false);
  const [optError, setOptError] = useState<string | null>(null);
  const [optMessage, setOptMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const c = await getCampaign(id);
      setCampaign(c);
    } catch (err) {
      setLoadError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [id]);

  const loadMetrics = useCallback(async () => {
    setMetricsError(null);
    try {
      const res = await listMetrics(id);
      setMetrics(res.data);
    } catch (err) {
      setMetricsError(errorMessage(err));
    }
  }, [id]);

  const loadOptimizations = useCallback(async () => {
    setOptimizationsError(null);
    try {
      const res = await listOptimizations(id);
      setOptimizations(res.data);
    } catch (err) {
      setOptimizationsError(errorMessage(err));
    }
  }, [id]);

  useEffect(() => {
    load();
    loadMetrics();
    loadOptimizations();
  }, [load, loadMetrics, loadOptimizations]);

  async function runLifecycle(action: string, fn: () => Promise<unknown>, confirmMsg?: string) {
    if (confirmMsg && !window.confirm(confirmMsg)) return;
    setLifecycleError(null);
    setLifecyclePending(action);
    try {
      await fn();
      await load();
    } catch (err) {
      setLifecycleError(errorMessage(err));
    } finally {
      setLifecyclePending(null);
    }
  }

  async function handleLink(e: FormEvent) {
    e.preventDefault();
    setLinkError(null);
    setLinkSubmitting(true);
    try {
      await linkAsset(id, linkAssetId.trim());
      setLinkAssetId('');
      await load();
    } catch (err) {
      setLinkError(errorMessage(err));
    } finally {
      setLinkSubmitting(false);
    }
  }

  async function handleUnlink(assetId: string) {
    if (!window.confirm(`Lepas tautan aset kreatif "${assetId}" dari kampanye ini?`)) return;
    setUnlinkError(null);
    setUnlinkPendingId(assetId);
    try {
      await unlinkAsset(id, assetId);
      await load();
    } catch (err) {
      setUnlinkError(errorMessage(err));
    } finally {
      setUnlinkPendingId(null);
    }
  }

  async function handleMetric(e: FormEvent) {
    e.preventDefault();
    setMetricError(null);
    setMetricMessage(null);
    setMetricSubmitting(true);
    try {
      await createMetric(id, {
        period_start: mPeriodStart,
        period_end: mPeriodEnd,
        spend: mSpend,
        gmv: mGmv,
        ctr: mCtr.trim() === '' ? null : Number(mCtr),
        cvr: mCvr.trim() === '' ? null : Number(mCvr),
        clicks: mClicks.trim() === '' ? null : Number(mClicks),
        impressions: mImpressions.trim() === '' ? null : Number(mImpressions),
        conversions: mConversions.trim() === '' ? null : Number(mConversions),
        entry_method: mEntryMethod,
      });
      setMetricMessage('Metric entry berhasil dicatat.');
      setMSpend('');
      setMGmv('');
      setMCtr('');
      setMCvr('');
      setMClicks('');
      setMImpressions('');
      setMConversions('');
      await load();
      await loadMetrics();
    } catch (err) {
      setMetricError(errorMessage(err));
    } finally {
      setMetricSubmitting(false);
    }
  }

  const isCreativeSwap = oChangeType === 'Creative Swap';

  // Budget guardrail UX hint (M8-OA-3): |after-before|/before > 50% needs AM/SPV
  // Ads/Director sign-off; an invalid/<=0 before is treated as >50% server-side.
  const budgetNeedsSignoff =
    oChangeType === 'Budget' &&
    (() => {
      const before = Number(oBefore);
      const after = Number(oAfter);
      if (oBefore.trim() === '' || Number.isNaN(before) || before <= 0) return true;
      if (oAfter.trim() === '' || Number.isNaN(after)) return false;
      return Math.abs(after - before) / before > 0.5;
    })();

  async function handleOptimization(e: FormEvent) {
    e.preventDefault();
    setOptError(null);
    setOptMessage(null);
    setOptSubmitting(true);
    try {
      await createOptimization(id, {
        change_type: oChangeType,
        before_value: isCreativeSwap ? '' : oBefore,
        after_value: isCreativeSwap ? '' : oAfter,
        reason: oReason,
        old_asset_id: isCreativeSwap ? oOldAsset : '',
        new_asset_id: isCreativeSwap ? oNewAsset : '',
      });
      setOptMessage('Optimization berhasil dicatat.');
      setOBefore('');
      setOAfter('');
      setOReason('');
      setOOldAsset('');
      setONewAsset('');
      await load(); // refresh optimization_count + linkage after a Creative Swap
      await loadOptimizations();
    } catch (err) {
      setOptError(errorMessage(err));
    } finally {
      setOptSubmitting(false);
    }
  }

  if (loading) return <div className="pageLoading">Memuat...</div>;

  if (loadError || !campaign) {
    return (
      <div className="stack">
        <Link href="/ads" className="muted">&larr; Kembali ke Ads</Link>
        <div className="alert alertError" role="alert">{loadError ?? 'Kampanye iklan tidak ditemukan.'}</div>
      </div>
    );
  }

  const roasTyped = isRoasTarget(campaign.target_kpi);
  // M16 LT-40 (ADC_SETTING_STATE): a campaign is born [Setting], not [Paused]
  // — the ad_campaign machine only has edges [Setting]->[Active]/[Ended], no
  // [Setting]->[Paused]. Every launch guardrail below that used to gate on
  // isPaused alone also applies at birth: a freshly created campaign needs
  // the same brief-approved + asset-linked checks before it can go [Active].
  const isSetting = campaign.status === '[Setting]';
  const isPaused = campaign.status === '[Paused]';
  const canLaunch = isSetting || isPaused;
  const isActive = campaign.status === '[Active]';
  const isEnded = campaign.status === '[Ended]';
  const hasLinkedAssets = campaign.linked_asset_ids.length > 0;

  return (
    <div className="stack">
      <div>
        <Link href="/ads" className="muted">&larr; Kembali ke Ads</Link>
      </div>

      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <h1>{campaign.id}</h1>
          <p className="muted">
            Klien: <Link href={`/clients/${campaign.client_id}`}>{campaign.client_id}</Link>
            {' '}&middot; Brief: {campaign.brief_id}
          </p>
          {/* The advertiser's route INTO the SKU Screener. `clients_select`
              (RLS) has no Ads arm, so an advertiser cannot list clients to find
              this id — this page is where they already have it, so the link
              carries it (see the screening page's own header for why the client
              is a field there and not a picker). */}
          <p className="muted" style={{ marginTop: 4 }}>
            <Link href={linkRiset(campaign.client_id).shopee}>Riset SKU Shopee klien ini &rarr;</Link>
            {' '}&middot;{' '}
            <Link href={linkRiset(campaign.client_id).tiktok}>Riset SKU &amp; video TikTok &rarr;</Link>
          </p>
        </div>
        <div className="row" style={{ gap: 8 }}>
          {roasTyped && campaign.escalation_flagged && (
            <span className="badge badge-red">ROAS di bawah target 2+ periode</span>
          )}
          <span className={`badge badge-${campaignBadgeTone(campaign.status)}`}>{campaign.status}</span>
        </div>
      </div>

      {/* Detail kampanye */}
      <section className="card">
        <div className="grid2">
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Platform</div>
            <div>{campaign.platform}</div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Objective</div>
            <div>{campaign.objective}</div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Budget Harian</div>
            <div>{campaign.budget_display}</div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Target KPI</div>
            <div>{campaign.target_kpi}</div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Rencana Mulai</div>
            <div>{formatDate(campaign.start_date)}</div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Rencana Selesai</div>
            <div>{campaign.end_date ? formatDate(campaign.end_date) : 'Belum ditentukan'}</div>
          </div>
          {/* ADS-PERIODE-IKLAN-AKTUAL (Improvement Req Account butir 6) — periode
              iklan SUNGGUHAN, terpisah dari rencana & durasi kontrak. */}
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Iklan Mulai (aktual)</div>
            <div>{campaign.iklan_mulai ? formatDate(campaign.iklan_mulai) : 'Belum dimulai'}</div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Iklan Selesai (aktual)</div>
            <div>
              {campaign.iklan_selesai
                ? formatDate(campaign.iklan_selesai)
                : campaign.iklan_mulai ? 'Masih berjalan' : '—'}
            </div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>
              Lama Iklan Berjalan &middot; <span title="Dihitung dari tanggal mulai s/d selesai (atau hari ini)">🔒 read-only</span>
            </div>
            <div>{campaign.hari_iklan_berjalan === null ? '—' : `${campaign.hari_iklan_berjalan} hari`}</div>
          </div>
          {/* ADS-REVISI-UI R1 — Budget Harian × hari iklan aktif (hari berjalan − hari jeda). */}
          <div>
            <div className="muted" style={{ fontSize: 12 }}>
              Hari Iklan Aktif &middot; <span title="Hari iklan berjalan dikurangi hari jeda (Pause)">🔒 read-only</span>
            </div>
            <div>{campaign.hari_iklan_aktif === null ? '—' : `${campaign.hari_iklan_aktif} hari`}</div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>
              Estimasi Budget Terpakai &middot; <span title="Budget Harian × Hari Iklan Aktif — dihitung otomatis, bukan spend aktual">🔒 read-only</span>
            </div>
            <div>{campaign.estimasi_budget_terpakai_display}</div>
          </div>
        </div>
      </section>

      {campaign.riset && (
        <section className="card">
          <div className="cardHeader">
            <h2>Riset yang Dipakai</h2>
            <span className="muted" style={{ fontSize: 12 }}>{campaign.riset.run_id}</span>
          </div>
          {campaign.riset.sku.length > 0 && (
            <ul>
              {campaign.riset.sku.map((s) => (
                <li key={s.kode}>
                  {s.nama} <span className="muted" style={{ fontSize: 12 }}>
                    ({s.label}
                    {s.budget_harian !== null && `, saran ${formatIDR(s.budget_harian)}/hari`}
                    {s.cpc_maks !== null && `, CPC maksimum ${formatIDR(s.cpc_maks)}`})
                  </span>
                </li>
              ))}
            </ul>
          )}
          {campaign.riset.video.length > 0 && (
            <VideoWinningTable
              videos={campaign.riset.video}
              namaSku={new Map(campaign.riset.sku.map((s) => [s.kode, s.nama]))}
            />
          )}
        </section>
      )}

      {/* Metrik computed read-only */}
      <section className="card">
        <div className="cardHeader">
          <h2>Metrik <span className="muted" style={{ fontSize: 12 }} title="Auto-calculated dari Metric Entry, tidak dapat diubah">🔒 read-only</span></h2>
        </div>
        <div className="grid2">
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Total Spend</div>
            <div>{campaign.total_spend_display}</div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Total GMV</div>
            <div>{campaign.total_gmv_display}</div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>ROAS</div>
            <div>{campaign.roas_display}</div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Jumlah Metric Entry</div>
            <div>{campaign.metric_entry_count}</div>
          </div>
          <div>
            <div className="muted" style={{ fontSize: 12 }}>Jumlah Optimasi</div>
            <div>{campaign.optimization_count}</div>
          </div>
          {roasTyped && (
            <div>
              <div className="muted" style={{ fontSize: 12 }}>Periode ROAS di Bawah Target (beruntun)</div>
              <div>{campaign.underperforming_streak}</div>
            </div>
          )}
        </div>
      </section>

      {/* Aset kreatif tertaut + guardrail launch */}
      <section className="card">
        <div className="cardHeader">
          <h2>Aset Kreatif Tertaut <span className="muted" style={{ fontSize: 12 }}>(opsional)</span></h2>
        </div>

        {/* ADS-REVISI-UI R5 — ID Creative opsional: Shopee Ads tidak memakainya dan
            tidak semua TikTok Ads memakainya. Aset yang DITAUTKAN tetap harus [Approved]. */}
        {canLaunch && !hasLinkedAssets && (
          <p className="muted" style={{ fontSize: 13 }}>
            Tautkan aset kreatif hanya bila iklan ini memakai creative dari tim Creative (mis. video TikTok).
            Kampanye tetap bisa diluncurkan tanpa aset.
          </p>
        )}

        {campaign.linked_asset_ids.length === 0 ? (
          <div className="emptyState">Belum ada aset kreatif tertaut.</div>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Asset ID</th>
                  {canManage && <th>Aksi</th>}
                </tr>
              </thead>
              <tbody>
                {campaign.linked_asset_ids.map((assetId) => (
                  <tr key={assetId}>
                    <td>{assetId}</td>
                    {canManage && (
                      <td>
                        <button
                          type="button"
                          className="btn btnGhost btnSm"
                          disabled={unlinkPendingId === assetId}
                          onClick={() => handleUnlink(assetId)}
                        >
                          {unlinkPendingId === assetId ? 'Memproses...' : 'Lepas Tautan'}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {unlinkError && <div className="alert alertError" role="alert">{unlinkError}</div>}

        {canManage && !isEnded && (
          <form className="form" onSubmit={handleLink} style={{ marginTop: 12 }}>
            {linkError && <div className="alert alertError" role="alert">{linkError}</div>}
            <div className="formRow">
              {/* B-5/K-3: dulu kolom teks "ketik AST-… dari ingatan". Server tetap
                  penentu akhir (aset harus [Approved] dan milik klien yang sama);
                  picker ini hanya membuat pilihannya BISA DITEMUKAN. */}
              <AssetPicker
                id="link-asset"
                label="Tautkan Aset (aset [Approved] milik klien kampanye)"
                clientId={campaign.client_id}
                sourceBriefId={campaign.source_creative_brief_id}
                value={linkAssetId}
                onChange={setLinkAssetId}
                required
                excludeIds={campaign.linked_asset_ids}
              />
            </div>
            <div>
              <button type="submit" className="btn btnPrimary" disabled={linkSubmitting}>
                {linkSubmitting ? 'Menautkan...' : 'Tautkan Aset'}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Aksi lifecycle */}
      {canManage && !isEnded && (
        <section className="card">
          <div className="cardHeader">
            <h2>Aksi Kampanye</h2>
          </div>
          {lifecycleError && <div className="alert alertError" role="alert">{lifecycleError}</div>}
          <div className="stack" style={{ gap: 12 }}>
            {canLaunch && !campaign.iklan_mulai && (
              <div className="row" style={{ gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                <div className="field">
                  <label htmlFor="tgl-mulai-iklan">Tanggal iklan mulai</label>
                  <input
                    id="tgl-mulai-iklan"
                    type="date"
                    max={todayWib()}
                    value={tanggalMulaiIklan}
                    onChange={(e) => setTanggalMulaiIklan(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="btn btnPrimary"
                  disabled={lifecyclePending !== null}
                  onClick={() => runLifecycle('launch', () => launchCampaign(id, tanggalMulaiIklan))}
                >
                  {lifecyclePending === 'launch' ? 'Memproses...' : 'Mulai Iklan'}
                </button>
              </div>
            )}
            <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
              {canLaunch && campaign.iklan_mulai && (
                <button
                  type="button"
                  className="btn btnPrimary"
                  disabled={lifecyclePending !== null}
                  onClick={() => runLifecycle('launch', () => launchCampaign(id))}
                >
                  {lifecyclePending === 'launch' ? 'Memproses...' : 'Lanjutkan Iklan (Resume)'}
                </button>
              )}
              {isActive && (
                <button
                  type="button"
                  className="btn btnSecondary"
                  disabled={lifecyclePending !== null}
                  onClick={() => runLifecycle('pause', () => pauseCampaign(id))}
                >
                  {lifecyclePending === 'pause' ? 'Memproses...' : 'Jeda (Pause)'}
                </button>
              )}
            </div>
            <div className="row" style={{ gap: 10, alignItems: 'flex-end', flexWrap: 'wrap' }}>
              {campaign.iklan_mulai && (
                <div className="field">
                  <label htmlFor="tgl-selesai-iklan">Tanggal iklan selesai</label>
                  <input
                    id="tgl-selesai-iklan"
                    type="date"
                    min={campaign.iklan_mulai}
                    max={todayWib()}
                    value={tanggalSelesaiIklan}
                    onChange={(e) => setTanggalSelesaiIklan(e.target.value)}
                  />
                </div>
              )}
              <button
                type="button"
                className="btn btnDanger"
                disabled={lifecyclePending !== null}
                onClick={() =>
                  runLifecycle(
                    'end',
                    () => endCampaign(id, campaign.iklan_mulai ? tanggalSelesaiIklan : undefined),
                    'Selesaikan iklan ini? Status [Ended] bersifat final dan tidak dapat dibatalkan.',
                  )
                }
              >
                {lifecyclePending === 'end'
                  ? 'Memproses...'
                  : campaign.iklan_mulai ? 'Selesai Iklan' : 'Akhiri (tanpa tayang)'}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Metric Entry */}
      <section className="card">
        <div className="cardHeader">
          <h2>Metric Entry</h2>
        </div>

        {canManage && (
          <form className="form" onSubmit={handleMetric}>
            {metricError && <div className="alert alertError" role="alert">{metricError}</div>}
            {metricMessage && <div className="alert alertSuccess" role="status">{metricMessage}</div>}
            <div className="formRow">
              <div className="field">
                <label htmlFor="m-start">Periode Mulai</label>
                <input id="m-start" type="date" required value={mPeriodStart} onChange={(e) => setMPeriodStart(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="m-end">Periode Selesai</label>
                <input id="m-end" type="date" required value={mPeriodEnd} onChange={(e) => setMPeriodEnd(e.target.value)} />
              </div>
            </div>
            <div className="formRow">
              <div className="field">
                <label htmlFor="m-spend">Spend (Rp)</label>
                <input id="m-spend" type="number" min="0" step="0.01" required value={mSpend} onChange={(e) => setMSpend(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="m-gmv">GMV dari Ads (Rp)</label>
                <input id="m-gmv" type="number" min="0" step="0.01" required value={mGmv} onChange={(e) => setMGmv(e.target.value)} />
              </div>
            </div>
            <div className="formRow">
              <div className="field">
                <label htmlFor="m-ctr">CTR % (opsional)</label>
                <input id="m-ctr" type="number" step="0.01" value={mCtr} onChange={(e) => setMCtr(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="m-cvr">CVR % (opsional)</label>
                <input id="m-cvr" type="number" step="0.01" value={mCvr} onChange={(e) => setMCvr(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="m-method">Metode Input</label>
                <select id="m-method" value={mEntryMethod} onChange={(e) => setMEntryMethod(e.target.value)}>
                  {ENTRY_METHOD_OPTIONS.map((m) => (
                    <option key={m} value={m}>{m}</option>
                  ))}
                </select>
              </div>
            </div>
            {/* T-3: hitungan mentah dari report platform. CTR/CVR/CPC/CPM di rekap
                mingguan di-blended dari Σ ini; kosongkan bila tak tersedia. */}
            <div className="formRow">
              <div className="field">
                <label htmlFor="m-clicks">Clicks (opsional)</label>
                <input id="m-clicks" type="number" min="0" step="1" value={mClicks} onChange={(e) => setMClicks(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="m-impressions">Impressions (opsional)</label>
                <input id="m-impressions" type="number" min="0" step="1" value={mImpressions} onChange={(e) => setMImpressions(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="m-conversions">Conversions (opsional)</label>
                <input id="m-conversions" type="number" min="0" step="1" value={mConversions} onChange={(e) => setMConversions(e.target.value)} />
              </div>
            </div>
            <div>
              <button type="submit" className="btn btnPrimary" disabled={metricSubmitting}>
                {metricSubmitting ? 'Menyimpan...' : 'Catat Metric Entry'}
              </button>
            </div>
          </form>
        )}

        {metricsError && <div className="alert alertError" role="alert">{metricsError}</div>}
        {metrics.length === 0 ? (
          <div className="emptyState">Belum ada metric entry.</div>
        ) : (
          <div className="table-wrap" style={{ marginTop: canManage ? 12 : 0 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Periode</th>
                  <th>Spend</th>
                  <th>GMV</th>
                  <th>Metode</th>
                  <th>Dicatat Oleh</th>
                  <th>Waktu</th>
                </tr>
              </thead>
              <tbody>
                {metrics.map((m) => (
                  <tr key={m.id}>
                    <td>{m.id}</td>
                    <td>{formatDate(m.period_start)} &ndash; {formatDate(m.period_end)}</td>
                    <td>{formatIDR(m.spend)}</td>
                    <td>{formatIDR(m.gmv)}</td>
                    <td>{m.entry_method}</td>
                    <td>{m.entered_by || '—'}</td>
                    <td>{formatDateTime(m.created_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Optimization Log */}
      <section className="card">
        <div className="cardHeader">
          <h2>Optimization Log</h2>
        </div>

        {canLogOptimization && !isEnded && (
          <form className="form" onSubmit={handleOptimization}>
            {isAccountDivision && !canManage && (
              <p className="muted" style={{ fontSize: 13 }}>
                Hanya AM pemilik klien kampanye ini yang dapat mencatat optimasi &mdash; permintaan dari
                akun Account lain akan ditolak server.
              </p>
            )}
            {optError && <div className="alert alertError" role="alert">{optError}</div>}
            {optMessage && <div className="alert alertSuccess" role="status">{optMessage}</div>}
            {budgetNeedsSignoff && (
              <div className="alert alertInfo" role="status">
                Penyesuaian budget lebih dari 50% memerlukan persetujuan AM/SPV Ads. Advertiser biasa
                akan ditolak server.
              </div>
            )}
            <div className="formRow">
              <div className="field">
                <label htmlFor="o-type">Jenis Perubahan</label>
                <select id="o-type" value={oChangeType} onChange={(e) => setOChangeType(e.target.value)}>
                  {CHANGE_TYPE_OPTIONS.map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>
            </div>

            {isCreativeSwap ? (
              <div className="formRow">
                <div className="field">
                  <label htmlFor="o-old-asset">Aset Lama (tertaut)</label>
                  <select id="o-old-asset" required value={oOldAsset} onChange={(e) => setOOldAsset(e.target.value)}>
                    <option value="">Pilih aset...</option>
                    {campaign.linked_asset_ids.map((a) => (
                      <option key={a} value={a}>{a}</option>
                    ))}
                  </select>
                </div>
                {/* Creative Swap: aset BARU juga dipilih dari daftar. Yang sudah
                    tertaut dikecualikan — menukar aset dengan dirinya sendiri
                    adalah satu-satunya pilihan yang pasti bukan yang dimaksud. */}
                <AssetPicker
                  id="o-new-asset"
                  label="Aset Baru (aset [Approved] klien kampanye)"
                  clientId={campaign.client_id}
                  sourceBriefId={campaign.source_creative_brief_id}
                  value={oNewAsset}
                  onChange={setONewAsset}
                  required
                  excludeIds={campaign.linked_asset_ids}
                />
              </div>
            ) : (
              <div className="formRow">
                <div className="field">
                  <label htmlFor="o-before">Nilai Sebelum</label>
                  <input id="o-before" required value={oBefore} onChange={(e) => setOBefore(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="o-after">Nilai Sesudah</label>
                  <input id="o-after" required value={oAfter} onChange={(e) => setOAfter(e.target.value)} />
                </div>
              </div>
            )}

            <div className="field">
              <label htmlFor="o-reason">Alasan</label>
              <input id="o-reason" required value={oReason} onChange={(e) => setOReason(e.target.value)} />
            </div>
            <div>
              <button type="submit" className="btn btnPrimary" disabled={optSubmitting}>
                {optSubmitting ? 'Menyimpan...' : 'Catat Optimasi'}
              </button>
            </div>
          </form>
        )}

        {optimizationsError && <div className="alert alertError" role="alert">{optimizationsError}</div>}
        {optimizations.length === 0 ? (
          <div className="emptyState">Belum ada catatan optimasi.</div>
        ) : (
          <div className="table-wrap" style={{ marginTop: canLogOptimization ? 12 : 0 }}>
            <table className="table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Jenis</th>
                  <th>Sebelum &rarr; Sesudah</th>
                  <th>Alasan</th>
                  <th>Aktor</th>
                  <th>Waktu</th>
                </tr>
              </thead>
              <tbody>
                {optimizations.map((o) => (
                  <tr key={o.id}>
                    <td>{o.id}</td>
                    <td>{o.change_type}</td>
                    <td>{o.before_value || '—'} &rarr; {o.after_value || '—'}</td>
                    <td>{o.reason}</td>
                    <td>{o.actor}</td>
                    <td>{formatDateTime(o.created_at)}</td>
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
