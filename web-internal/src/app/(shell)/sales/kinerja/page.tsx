'use client';

import { useCallback, useEffect, useState } from 'react';
import { errorMessage } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { SOURCES } from '@/lib/leads';
import {
  downloadSalesReportCsv,
  getSalesReport,
  listSalesTargets,
  METRIC_KEYS,
  METRIC_LABELS,
  metricNeedsParam,
  salesPerfByMonth,
  salesPerfBySalesperson,
  salesPerfBySource,
  setSalesTarget,
  type LeadSourceRow,
  type MetricKey,
  type SalesPerfMonthRow,
  type SalesPerfRow,
  type SalesReport,
  type SalesTarget,
} from '@/lib/salesperf';

type Tab = 'laporan' | 'sales' | 'bulan' | 'sumber' | 'target';

/** "—" for a null ratio/day/money field — the server already decided division-by-zero, never recompute. */
function dash(v: string | number | null): string {
  return v === null ? '—' : String(v);
}

/** Label jenis deal — cermin `salesperf.JENIS_DEAL_LABEL`. */
const JENIS_LABEL: Record<string, string> = { baru: 'Baru', perpanjangan: 'Perpanjangan', cross_sell: 'Cross Sell' };

/** Badge status rilis — warna sama dengan kolom Status Rilis di Direktori Klien. */
function RilisBadge({ status }: { status: string }) {
  return <span className={`badge ${status === 'Dirilis' ? 'badge-green' : 'badge-amber'}`}>{status}</span>;
}

/** Renders a metric-keyed OKR value in its own unit: Rupiah when the server sent an `_idr` sibling, a percentage for the ratio metric, a plain count otherwise. Never re-derives the unit from the metric_key string itself — that stays server-decided. */
function formatMetricValue(value: string | null, valueIdr: string | null, metricKey: string): string {
  if (value === null) return '—';
  if (valueIdr !== null) return valueIdr;
  return metricKey === 'closing_ratio_qualified_pct' ? `${Number(value)}%` : String(Number(value));
}

export default function KinerjaSalesPage() {
  const { role } = useAuth();
  const division = (role?.division ?? '').toLowerCase();
  const isFinance = division === 'finance';
  // Cermin `salesperf.canViewSalesPerf` — corong prospek + OKR.
  const canViewPerf = !!(role?.director || role?.od || division === 'sales');
  // Cermin `salesperf.canViewSalesReport` — Finance ikut, karena laporan
  // penjualan hanya menyentuh tabel uang + layanan yang memang boleh ia baca.
  const canViewReport = canViewPerf || isFinance;
  const canManageTarget = !!(role?.director || role?.od);

  // Finance HANYA punya tab Laporan. Tab lain akan menjawab 403 untuknya (dan
  // itu benar — ia tidak punya lengan RLS ke `leads`/`prospect_attempts`), jadi
  // membukanya sebagai tab yang bisa diklik hanya menawarkan galat.
  const [tab, setTab] = useState<Tab>(isFinance ? 'laporan' : 'sales');
  const [from, setFrom] = useState(''); // "YYYY-MM"
  const [to, setTo] = useState('');
  const [salesperson, setSalesperson] = useState('');
  const [source, setSource] = useState('');

  const [report, setReport] = useState<SalesReport | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [salesRows, setSalesRows] = useState<SalesPerfRow[]>([]);
  const [monthRows, setMonthRows] = useState<SalesPerfMonthRow[]>([]);
  const [sourceRows, setSourceRows] = useState<LeadSourceRow[]>([]);
  const [targets, setTargets] = useState<SalesTarget[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const filter = { from: from || undefined, to: to || undefined, salesperson: salesperson || undefined, source: source || undefined };

  const load = useCallback(async () => {
    if (!canViewReport) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    // Galat ekspor menempel pada tab Laporan; berpindah tab (atau mengubah
    // filter) membuatnya usang, dan galat usang lebih membingungkan daripada
    // tidak ada galat sama sekali.
    setExportError(null);
    try {
      if (tab === 'laporan') {
        setReport((await getSalesReport(filter)).data);
      } else if (tab === 'sales') {
        setSalesRows((await salesPerfBySalesperson(filter)).data);
      } else if (tab === 'bulan') {
        setMonthRows((await salesPerfByMonth(filter)).data);
      } else if (tab === 'sumber') {
        setSourceRows((await salesPerfBySource(filter)).data);
      } else if (tab === 'target') {
        const periodStart = from ? `${from}-01` : `${new Date().toISOString().slice(0, 7)}-01`;
        setTargets((await listSalesTargets(periodStart)).data);
      }
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canViewReport, tab, from, to, salesperson, source]);

  useEffect(() => {
    load();
  }, [load]);

  // --- Target edit form (Director/OD only) ---
  const [editSalesperson, setEditSalesperson] = useState('');
  const [editAmount, setEditAmount] = useState('');
  const [editKind, setEditKind] = useState<'bulan' | 'kuartal' | 'tahun'>('bulan');
  const [editMetric, setEditMetric] = useState<MetricKey>('omzet');
  const [editParam, setEditParam] = useState('');
  const [editSubmitting, setEditSubmitting] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);

  async function handleSetTarget(e: React.FormEvent) {
    e.preventDefault();
    setEditError(null);
    setEditSubmitting(true);
    try {
      const periodStart = editKind === 'tahun'
        ? `${(from || new Date().toISOString().slice(0, 7)).slice(0, 4)}-01-01`
        : from ? `${from}-01` : `${new Date().toISOString().slice(0, 7)}-01`;
      await setSalesTarget({
        salesperson_id: editSalesperson,
        period_start: periodStart,
        period_kind: editKind,
        metric_key: editMetric,
        metric_param: metricNeedsParam(editMetric) ? editParam : undefined,
        target_value: editAmount,
      });
      setEditSalesperson('');
      setEditAmount('');
      setEditParam('');
      await load();
    } catch (err) {
      setEditError(errorMessage(err));
    } finally {
      setEditSubmitting(false);
    }
  }

  async function handleExport() {
    setExportError(null);
    setExporting(true);
    try {
      // Filter yang SAMA dengan yang sedang ditampilkan — berkasnya tidak
      // pernah berisi lebih (atau kurang) dari tabel di atasnya.
      await downloadSalesReportCsv(filter);
    } catch (err) {
      setExportError(errorMessage(err));
    } finally {
      setExporting(false);
    }
  }

  if (!canViewReport) {
    return (
      <div className="stack">
        <div>
          <h1>Kinerja Sales</h1>
          <p className="muted">Dashboard M0 §7.1: closing rate, deal cycle, lead per sumber, dan OKR per sales.</p>
        </div>
        <section className="card">
          <div className="alert alertError" role="alert">Anda tidak memiliki akses ke data ini.</div>
        </section>
      </div>
    );
  }

  return (
    <div className="stack">
      <div>
        <h1>Kinerja Sales</h1>
        <p className="muted">
          Dashboard M0 §7.1: closing rate, deal cycle, lead per sumber, dan OKR per sales. Sales staff
          otomatis hanya melihat barisnya sendiri — server yang membatasi.
        </p>
        <p className="muted">
          Tab <strong>Laporan Penjualan</strong> (uang + rekap layanan, bisa diekspor) terbuka untuk
          Finance dan Head Sales. Tab lainnya berisi corong prospek dan tetap milik Sales/OD/Director.
        </p>
      </div>

      <section className="card">
        <div className="cardHeader">
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className={`btn btnSm ${tab === 'laporan' ? 'btnPrimary' : 'btnSecondary'}`} onClick={() => setTab('laporan')}>Laporan Penjualan</button>
            {canViewPerf && (
              <>
                <button className={`btn btnSm ${tab === 'sales' ? 'btnPrimary' : 'btnSecondary'}`} onClick={() => setTab('sales')}>Per Sales</button>
                <button className={`btn btnSm ${tab === 'bulan' ? 'btnPrimary' : 'btnSecondary'}`} onClick={() => setTab('bulan')}>Per Bulan</button>
                <button className={`btn btnSm ${tab === 'sumber' ? 'btnPrimary' : 'btnSecondary'}`} onClick={() => setTab('sumber')}>Sumber Lead</button>
                <button className={`btn btnSm ${tab === 'target' ? 'btnPrimary' : 'btnSecondary'}`} onClick={() => setTab('target')}>Target</button>
              </>
            )}
          </div>
          {tab === 'laporan' && (
            <button className="btn btnSm btnSecondary" onClick={handleExport} disabled={exporting || loading}>
              {exporting ? 'Menyiapkan...' : 'Ekspor CSV'}
            </button>
          )}
        </div>

        <div className="formRow" style={{ marginBottom: 16 }}>
          <div className="field">
            <label htmlFor="kinerja-from">Dari (bulan)</label>
            <input id="kinerja-from" type="month" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="kinerja-to">Sampai (bulan)</label>
            <input id="kinerja-to" type="month" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          {tab !== 'target' && (
            <div className="field">
              <label htmlFor="kinerja-sales">Sales (Employee ID)</label>
              <input
                id="kinerja-sales"
                type="text"
                placeholder="Kosongkan untuk semua"
                value={salesperson}
                onChange={(e) => setSalesperson(e.target.value)}
              />
            </div>
          )}
          {/* Sumber Lead menyaring lewat `leads`, tabel yang Finance tidak boleh
              baca dan yang memang tidak ikut dalam laporan penjualan. Karena
              itu filter ini sengaja tidak muncul pada tab Laporan — kalau ia
              muncul dan tidak berpengaruh, pembacanya akan menyimpulkan
              angkanya yang salah. */}
          {(tab === 'sales' || tab === 'bulan' || tab === 'sumber') && (
            <div className="field">
              <label htmlFor="kinerja-source">Sumber Lead</label>
              <select id="kinerja-source" value={source} onChange={(e) => setSource(e.target.value)}>
                <option value="">Semua sumber</option>
                {SOURCES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>
          )}
        </div>

        {loading && <p className="muted">Memuat...</p>}
        {error && <div className="alert alertError" role="alert">{error}</div>}
        {exportError && <div className="alert alertError" role="alert">{exportError}</div>}

        {!loading && !error && tab === 'laporan' && (
          report === null ? (
            <div className="emptyState">Tidak ada data untuk filter ini.</div>
          ) : (
            <>
              {/* Feedback Sales/OD 27-10: Omzet Kotor dipecah menurut status
                  rilis Finance. Kedua angka datang dari server dan menjumlah
                  ke Omzet Kotor persis — layar tidak menghitung ulang. */}
              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 16 }}>
                <div className="card" style={{ flex: '1 1 240px' }}>
                  <div className="muted">Disetujui Finance (sudah dirilis)</div>
                  <h3 style={{ margin: '4px 0' }}>{report.total.omzet_dirilis_idr}</h3>
                  <div>{report.total.klien_dirilis} klien</div>
                </div>
                <div className="card" style={{ flex: '1 1 240px' }}>
                  <div className="muted">Closed-Success, Menunggu Finance</div>
                  <h3 style={{ margin: '4px 0' }}>{report.total.omzet_menunggu_finance_idr}</h3>
                  <div>{report.total.klien_menunggu_finance} klien</div>
                </div>
                <div className="card" style={{ flex: '1 1 240px' }}>
                  <div className="muted">Total Omzet Kotor</div>
                  <h3 style={{ margin: '4px 0' }}>{report.total.omzet_kotor_idr}</h3>
                  <div>{report.total.klien_count} klien</div>
                </div>
              </div>
              <p className="muted">
                Status rilis dibaca saat ini: deal &quot;Menunggu Finance&quot; pindah ke &quot;Disetujui
                Finance&quot; begitu Finance memverifikasi pembayaran pertamanya. Satu klien dihitung
                Menunggu Finance bila salah satu deal-nya di periode ini belum dirilis.
              </p>
              <p className="muted">
                <strong>Klien Refund</strong> (jumlah klien yang di-refund) dan <strong>Nilai Refund</strong>{' '}
                (total nominal refund) dihitung pada <strong>bulan refund disetujui Finance</strong>, mengikuti
                periode dan filter sales yang dipilih. <strong>Omzet Bersih = Omzet Kotor − Nilai Refund</strong>;
                Klien Bersih = Klien − Klien Void − Klien Refund. Klien Void &amp; Nilai Void ditampilkan sebagai
                informasi dan <strong>tidak</strong> mengurangi Omzet Bersih (void = batal tanpa pengembalian dana).
              </p>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Sales</th><th>Level</th><th>Total Sales (deal)</th>
                      <th>Klien Baru</th><th>Perpanjangan</th><th>Cross Sell</th>
                      <th>Klien</th><th>Klien Void</th><th>Klien Refund<span className="badge badge-blue" style={{ marginLeft: 4, fontSize: 10 }}>BARU</span></th><th>Klien Bersih</th>
                      <th>Omzet Kotor</th><th>Nilai Void</th><th>Nilai Refund<span className="badge badge-blue" style={{ marginLeft: 4, fontSize: 10 }}>BARU</span></th><th>Omzet Bersih</th>
                      <th>Klien Disetujui Finance</th><th>Omzet Disetujui Finance</th>
                      <th>Klien Menunggu Finance</th><th>Omzet Menunggu Finance</th>
                      <th>Komisi Kontrak</th><th>Komisi Diakui</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.rows.map((r) => (
                      <tr key={r.salesperson_id}>
                        <td>{r.nama} <span className="muted">({r.salesperson_id})</span></td>
                        <td>{r.level_sales}</td>
                        <td>{r.total_deal}</td>
                        <td>{r.klien_baru}</td>
                        <td>{r.klien_perpanjangan}</td>
                        <td>{r.klien_cross_sell}</td>
                        <td>{r.klien}</td>
                        <td>{r.klien_void}</td>
                        <td>{r.klien_refund}</td>
                        <td>{r.klien_bersih}</td>
                        <td>{r.omzet_kotor_idr}</td>
                        <td>{r.nilai_void_idr}</td>
                        <td>{r.nilai_refund_idr}</td>
                        <td>{r.omzet_bersih_idr}</td>
                        <td>{r.klien_dirilis}</td>
                        <td>{r.omzet_dirilis_idr}</td>
                        <td>{r.klien_menunggu_finance}</td>
                        <td>{r.omzet_menunggu_finance_idr}</td>
                        <td>{r.komisi_kontrak_idr}</td>
                        <td>{r.komisi_diakui_idr}</td>
                      </tr>
                    ))}
                  </tbody>
                  {/* Baris TOTAL (ketokan pemilik #4). Setiap angka di sini
                      datang APA ADANYA dari server: `total_deal`/`klien_count`
                      adalah COUNT(DISTINCT ...), bukan penjumlahan kolom di
                      atasnya — satu deal yang dijual berdua muncul pada dua
                      baris dan menjumlahkannya akan melaporkannya dua kali.
                      `klien_void`/`klien_bersih` di baris TOTAL SAMA-SAMA
                      COUNT(DISTINCT ...) (Paket V) — bukan Σ kolom di atasnya. */}
                  <tfoot>
                    <tr>
                      <th>TOTAL</th>
                      <th className="muted">{report.total.salesperson_count} sales</th>
                      <th>{report.total.total_deal}</th>
                      <th colSpan={3}></th>
                      <th>{report.total.klien_count}</th>
                      <th>{report.total.klien_void}</th>
                      <th>{report.total.klien_refund}</th>
                      <th>{report.total.klien_bersih}</th>
                      <th>{report.total.omzet_kotor_idr}</th>
                      <th>{report.total.nilai_void_idr}</th>
                      <th>{report.total.nilai_refund_idr}</th>
                      <th>{report.total.omzet_bersih_idr}</th>
                      <th>{report.total.klien_dirilis}</th>
                      <th>{report.total.omzet_dirilis_idr}</th>
                      <th>{report.total.klien_menunggu_finance}</th>
                      <th>{report.total.omzet_menunggu_finance_idr}</th>
                      <th>{report.total.komisi_kontrak_idr}</th>
                      <th>{report.total.komisi_diakui_idr}</th>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <h3 style={{ marginTop: 24 }}>Rekap Layanan Terjual</h3>
              {report.services.length === 0 ? (
                <div className="emptyState">Belum ada layanan terjual untuk filter ini.</div>
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr><th>Layanan</th><th>Master Service ID</th><th>Jumlah</th><th>Nilai</th></tr>
                    </thead>
                    <tbody>
                      {report.services.map((s) => (
                        <tr key={s.master_service_id}>
                          <td>{s.nama}</td>
                          <td className="muted">{s.master_service_id}</td>
                          <td>{s.jumlah}</td>
                          <td>{s.nilai_idr}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {/* Feedback Head of Sales 26-10: klien MANA yang closing. Satu
                  baris per deal (transaksi); Σ kolom "Omzet (porsi)" sama
                  dengan Omzet Kotor di baris TOTAL di atas. */}
              <h3 style={{ marginTop: 24 }}>Rekap Klien Closing</h3>
              {report.clients.length === 0 ? (
                <div className="emptyState">Belum ada klien closing untuk filter ini.</div>
              ) : (
                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th>Tanggal Closing</th><th>Client ID</th><th>Nama Klien</th><th>Sales PIC</th>
                        <th>Jenis</th><th>Paket / Layanan</th><th>Nilai Deal</th><th>Omzet (porsi)</th>
                        <th>Status Rilis</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.clients.map((c) => (
                        <tr key={c.transaction_id}>
                          <td>{c.tanggal_closing}</td>
                          <td>{c.client_id} <span className="muted">({c.transaction_id})</span></td>
                          <td>{c.nama_klien ?? '—'}</td>
                          <td>
                            {c.sales_pic.map((p) => (
                              <div key={p.salesperson_id}>
                                {p.nama}{c.sales_pic.length > 1 && <span className="muted"> ({p.basis_points / 100}%)</span>}
                              </div>
                            ))}
                          </td>
                          <td>{JENIS_LABEL[c.jenis] ?? c.jenis}</td>
                          <td>
                            {c.layanan.length === 0 && c.layanan_void.length === 0 ? '—' : c.layanan.join(', ')}
                            {c.layanan_void.length > 0 && (
                              <div className="muted">Void: {c.layanan_void.join(', ')}</div>
                            )}
                            {c.layanan_refund.length > 0 && (
                              <div className="muted">Refund: {c.layanan_refund.join(', ')}</div>
                            )}
                          </td>
                          <td>{c.nilai_deal_idr}</td>
                          <td>{c.omzet_idr}</td>
                          <td>
                            <RilisBadge status={c.status_rilis} />
                            {c.tanggal_rilis && <div className="muted">{c.tanggal_rilis}</div>}
                            {c.bulan_semua_void && <div><span className="badge badge-red">Void {c.bulan_semua_void}</span></div>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )
        )}

        {!loading && !error && tab === 'sales' && (
          salesRows.length === 0 ? (
            <div className="emptyState">Tidak ada data untuk filter ini.</div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Sales</th><th>Level</th><th>Leads</th><th>Scouting</th><th>Contacted</th>
                    <th>Qualified</th><th>Non-Qualified</th><th>Negotiating</th><th>Closed</th><th>Lost</th>
                    <th>Closing Rate</th><th>Qualified Rate</th><th>Deal Cycle (hari)</th>
                    <th>Follow Up</th><th>Visit</th><th>Online Meeting</th>
                    <th>Total Sales (deal)</th>
                    <th>Klien Baru</th><th>Perpanjangan</th><th>Cross Sell</th>
                    <th>Klien</th><th>Klien Void</th><th>Klien Refund<span className="badge badge-blue" style={{ marginLeft: 4, fontSize: 10 }}>BARU</span></th><th>Klien Bersih</th>
                    <th>Omzet Kotor</th><th>Nilai Void</th><th>Nilai Refund<span className="badge badge-blue" style={{ marginLeft: 4, fontSize: 10 }}>BARU</span></th><th>Omzet Bersih</th>
                    <th>Klien Disetujui Finance</th><th>Omzet Disetujui Finance</th>
                    <th>Klien Menunggu Finance</th><th>Omzet Menunggu Finance</th>
                    <th>Komisi Kontrak</th><th>Komisi Diakui</th>
                    <th>Target</th><th>Pencapaian</th><th>Sisa Target</th><th>MoM</th>
                  </tr>
                </thead>
                <tbody>
                  {salesRows.map((r) => (
                    <tr key={r.salesperson_id}>
                      <td>{r.nama} <span className="muted">({r.salesperson_id})</span></td>
                      <td>{r.level_sales}</td>
                      <td>{r.leads_registered}</td>
                      <td>{r.leads_scouting}</td>
                      <td>{r.contacted}</td>
                      <td>{r.qualified}</td>
                      <td>{r.non_qualified}</td>
                      <td>{r.negotiating}</td>
                      <td>{r.closed_success}</td>
                      <td>{r.closed_lost}</td>
                      <td>{dash(r.closing_rate_pct === null ? null : `${r.closing_rate_pct}%`)}</td>
                      <td>{dash(r.qualified_rate_pct === null ? null : `${r.qualified_rate_pct}%`)}</td>
                      <td>{dash(r.avg_deal_cycle_days)}</td>
                      <td>{r.effort_follow_up}</td>
                      <td>{r.effort_visit}</td>
                      <td>{r.effort_online_meeting}</td>
                      <td>{r.total_deal}</td>
                      <td>{r.klien_baru}</td>
                      <td>{r.klien_perpanjangan}</td>
                      <td>{r.klien_cross_sell}</td>
                      <td>{r.klien}</td>
                      <td>{r.klien_void}</td>
                      <td>{r.klien_refund}</td>
                      <td>{r.klien_bersih}</td>
                      <td>{r.omzet_kotor_idr}</td>
                      <td>{r.nilai_void_idr}</td>
                      <td>{r.nilai_refund_idr}</td>
                      <td>{r.omzet_bersih_idr}</td>
                      <td>{r.klien_dirilis}</td>
                      <td>{r.omzet_dirilis_idr}</td>
                      <td>{r.klien_menunggu_finance}</td>
                      <td>{r.omzet_menunggu_finance_idr}</td>
                      <td>{r.komisi_kontrak_idr}</td>
                      <td>{r.komisi_diakui_idr}</td>
                      <td>{dash(r.target_omzet_idr)}</td>
                      <td>{dash(r.pencapaian_pct === null ? null : `${r.pencapaian_pct}%`)}</td>
                      <td>{dash(r.sisa_target_idr)}</td>
                      <td>{dash(r.mom_pct === null ? null : `${r.mom_pct}%`)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {!loading && !error && tab === 'bulan' && (
          monthRows.length === 0 ? (
            <div className="emptyState">Tidak ada data untuk filter ini.</div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Periode</th><th>Sales</th><th>Closing</th><th>Closing Rate</th>
                    <th>Deal Cycle (hari)</th>
                    <th>Klien</th><th>Klien Void</th><th>Klien Refund<span className="badge badge-blue" style={{ marginLeft: 4, fontSize: 10 }}>BARU</span></th><th>Klien Bersih</th>
                    <th>Omzet Kotor</th><th>Nilai Void</th><th>Nilai Refund<span className="badge badge-blue" style={{ marginLeft: 4, fontSize: 10 }}>BARU</span></th><th>Omzet Bersih</th>
                    <th>Komisi Diakui</th><th>Pencapaian</th><th>MoM</th>
                  </tr>
                </thead>
                <tbody>
                  {monthRows.map((r) => (
                    <tr key={`${r.salesperson_id}-${r.period}`}>
                      <td>{r.period}</td>
                      <td>{r.nama}</td>
                      <td>{r.closed_success}</td>
                      <td>{dash(r.closing_rate_pct === null ? null : `${r.closing_rate_pct}%`)}</td>
                      <td>{dash(r.avg_deal_cycle_days)}</td>
                      <td>{r.klien}</td>
                      <td>{r.klien_void}</td>
                      <td>{r.klien_refund}</td>
                      <td>{r.klien_bersih}</td>
                      <td>{r.omzet_kotor_idr}</td>
                      <td>{r.nilai_void_idr}</td>
                      <td>{r.nilai_refund_idr}</td>
                      <td>{r.omzet_bersih_idr}</td>
                      <td>{r.komisi_diakui_idr}</td>
                      <td>{dash(r.pencapaian_pct === null ? null : `${r.pencapaian_pct}%`)}</td>
                      <td>{dash(r.mom_pct === null ? null : `${r.mom_pct}%`)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {!loading && !error && tab === 'sumber' && (
          sourceRows.length === 0 ? (
            <div className="emptyState">Tidak ada data untuk filter ini.</div>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Periode</th><th>Sumber</th><th>Campaign</th><th>Leads</th>
                    <th>Qualified</th><th>Non-Qualified</th><th>Closing</th><th>Conversion Rate</th><th>Omzet</th>
                  </tr>
                </thead>
                <tbody>
                  {sourceRows.map((r, i) => (
                    <tr key={`${r.period}-${r.source}-${r.campaign_id ?? ''}-${i}`}>
                      <td>{r.period}</td>
                      <td>{r.source}</td>
                      <td>{r.campaign_name ?? (r.campaign_id ?? '—')}</td>
                      <td>{r.leads}</td>
                      <td>{r.qualified}</td>
                      <td>{r.non_qualified}</td>
                      <td>{r.closing}</td>
                      <td>{dash(r.conversion_rate_pct === null ? null : `${r.conversion_rate_pct}%`)}</td>
                      <td>{r.omzet_idr}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        )}

        {!loading && !error && tab === 'target' && (
          <>
            {canManageTarget && (
              <form onSubmit={handleSetTarget} className="formRow" style={{ marginBottom: 16 }}>
                <div className="field">
                  <label htmlFor="target-sales">Sales (Employee ID)</label>
                  <input id="target-sales" type="text" required value={editSalesperson} onChange={(e) => setEditSalesperson(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="target-kind">Jenis Periode</label>
                  <select id="target-kind" value={editKind} onChange={(e) => setEditKind(e.target.value as 'bulan' | 'kuartal' | 'tahun')}>
                    <option value="bulan">Bulanan</option>
                    <option value="kuartal">Kuartalan</option>
                    <option value="tahun">Tahunan</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="target-metric">Metrik OKR</label>
                  <select id="target-metric" value={editMetric} onChange={(e) => setEditMetric(e.target.value as MetricKey)}>
                    {METRIC_KEYS.map((k) => (
                      <option key={k} value={k}>{METRIC_LABELS[k]}</option>
                    ))}
                  </select>
                </div>
                {metricNeedsParam(editMetric) && (
                  <div className="field">
                    <label htmlFor="target-param">Ambang Nilai Kontrak (Rp)</label>
                    <input id="target-param" type="text" required placeholder="10000000" value={editParam} onChange={(e) => setEditParam(e.target.value)} />
                  </div>
                )}
                <div className="field">
                  <label htmlFor="target-amount">Nilai Target</label>
                  <input id="target-amount" type="text" required placeholder={editMetric === 'omzet' ? '10000000' : editMetric === 'closing_ratio_qualified_pct' ? '35' : '30'} value={editAmount} onChange={(e) => setEditAmount(e.target.value)} />
                </div>
                <div className="field" style={{ alignSelf: 'flex-end' }}>
                  <button type="submit" className="btn btnPrimary btnSm" disabled={editSubmitting}>
                    {editSubmitting ? 'Menyimpan...' : 'Simpan Target'}
                  </button>
                </div>
              </form>
            )}
            {editError && <div className="alert alertError" role="alert">{editError}</div>}
            {targets.length === 0 ? (
              <div className="emptyState">Belum ada target untuk periode ini.</div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Sales</th><th>Periode</th><th>Jenis</th><th>Metrik</th>
                      <th>Ambang</th><th>Target</th><th>Realisasi</th><th>Pencapaian</th><th>Diperbarui</th>
                    </tr>
                  </thead>
                  <tbody>
                    {targets.map((t) => (
                      <tr key={`${t.salesperson_id}-${t.period_start}-${t.period_kind}-${t.metric_key}`}>
                        <td>{t.salesperson_id}</td>
                        <td>{t.period_start}</td>
                        <td>{t.period_kind}</td>
                        <td>{METRIC_LABELS[t.metric_key as MetricKey] ?? t.metric_key}</td>
                        <td>{t.metric_param_idr ?? '—'}</td>
                        <td>{formatMetricValue(t.target_value, t.target_value_idr, t.metric_key)}</td>
                        <td>{formatMetricValue(t.actual_value, t.actual_value_idr, t.metric_key)}</td>
                        <td>{dash(t.achieved_pct === null ? null : `${t.achieved_pct}%`)}</td>
                        <td>{t.updated_by}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
