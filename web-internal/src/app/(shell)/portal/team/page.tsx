'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { errorMessage } from '@/lib/api';
import { CatatanSkorAkhir, NamaKaryawan } from '@/components/PerformaTim';
import { useAuth } from '@/lib/auth-context';
import { formatPeriodLabel } from '@/lib/performance';
import StatusBadge from '@/components/StatusBadge';
import {
  PORTAL_TEAM_DIVISIONS,
  getSalesServiceBoard,
  getTeamPortalFull,
  type SalesServiceBoard,
  type TeamPortalFull,
} from '@/lib/portal';

function formatDateTime(value: string | null | undefined) {
  if (!value) return '—';
  return new Date(value).toLocaleString('id-ID');
}

export default function TeamPortalPage() {
  const { role } = useAuth();

  // Cermin gate TeamPortalFor (portal.go): hanya lead divisi ybs. atau Director;
  // division kosong = 403 (Director wajib memilih). Audiens Rule 10 = divisi
  // ber-skor M14 (Sales ikut sejak 2026-11-06) — lead divisi lain (Finance/Marketing) mendapat 404 dari
  // rollup (edge terdokumentasi DECISIONS W3-M15-C1), jadi jangan ditembak.
  const isDirector = Boolean(role?.director);
  // 2026-12-15: SPV = rollup se-divisi; Lead = rollup timnya (RLS menyempitkan).
  const isLead = role?.level === 'spv' || role?.level === 'lead';
  const ownDivision = role?.division ?? '';
  const ownScored = (PORTAL_TEAM_DIVISIONS as readonly string[]).some(
    (d) => d.toLowerCase() === ownDivision.toLowerCase(),
  );
  const canView = isDirector || (isLead && ownScored);
  const leadOutOfScope = !isDirector && isLead && !ownScored;
  // Keputusan 2026-11-27 `sales-pic-delivery-klien-baca`: Sales STAFF membuka
  // halaman ini tapi HANYA mendapat board Progres Layanan klien yang ia closing
  // (server memfilter `sales_pic_id`). Rollup skor tim (GET /portal/team) tetap
  // khusus lead/Director — tidak ditembak untuk staff.
  const salesStaffView = !isDirector && !isLead && ownDivision.toLowerCase() === 'sales';

  const [division, setDivision] = useState<string>('');
  const effectiveDivision = division || (isDirector ? '' : ownScored ? ownDivision : '');

  const [portal, setPortal] = useState<TeamPortalFull | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!canView || !effectiveDivision) return;
    setLoading(true);
    setError(null);
    try {
      const res = await getTeamPortalFull(effectiveDivision);
      setPortal(res);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [canView, effectiveDivision]);

  useEffect(() => {
    load();
  }, [load]);

  if (salesStaffView) {
    return (
      <div className="stack">
        <div>
          <h1>Kinerja Divisi</h1>
          <p className="muted">
            Progres layanan klien yang Anda closing (Sales PIC). Klik kartu untuk membuka Unified Board,
            Delivery Klien, dan Riset &amp; Interview klien tersebut (read-only).
          </p>
        </div>
        <SalesServiceBoardSection />
      </div>
    );
  }

  if (!canView) {
    return (
      <div className="stack">
        <div>
          <h1>Portal Tim</h1>
          <p className="muted">
            Landing SPV/Lead (M15-C1 Rule 10) &mdash; sumber: <code>GET /portal/team</code>.
          </p>
        </div>
        <div className="alert alertInfo" role="status">
          {leadOutOfScope
            ? `Portal Tim menampilkan rollup skor KPI M14 — cakupannya divisi ${PORTAL_TEAM_DIVISIONS.join(', ')}. Divisi Anda (${ownDivision || '—'}) berada di luar cakupan tersebut.`
            : 'Halaman ini khusus SPV/Lead divisi dan Direktur.'}
        </div>
      </div>
    );
  }

  return (
    <div className="stack">
      <div>
        <h1>Portal Tim</h1>
        <p className="muted">
          Landing SPV/Lead (M15-C1 Rule 10): rollup performa divisi + ringkas klien + antrian
          block-request &mdash; sumber: <code>GET /portal/team</code>.
        </p>
      </div>

      {isDirector && (
        <section className="card">
          <div className="formRow">
            <div className="field">
              <label htmlFor="team-division">Divisi</label>
              <select id="team-division" value={division} onChange={(e) => setDivision(e.target.value)}>
                {!division && <option value="">Pilih divisi...</option>}
                {PORTAL_TEAM_DIVISIONS.map((d) => (
                  <option key={d} value={d}>{d}</option>
                ))}
              </select>
            </div>
          </div>
        </section>
      )}

      {!effectiveDivision && !loading && (
        <div className="alert alertInfo" role="status">
          Pilih divisi terlebih dahulu untuk melihat Portal Tim.
        </div>
      )}
      {loading && <p className="muted">Memuat...</p>}
      {error && <div className="alert alertError" role="alert">{error}</div>}

      {!loading && !error && portal && (
        <>
          <section className="card">
            <div className="cardHeader">
              <h2>
                Rollup Performa &mdash; {portal.division}{' '}
                <span className="muted" style={{ fontSize: 12 }} title="Auto-calculated (M14), tidak dapat diubah">🔒 read-only</span>
              </h2>
            </div>
            <p className="muted" style={{ fontSize: 12 }}>
              Periode {portal.performance_rollup.period ? formatPeriodLabel(portal.performance_rollup.period) : '—'} &middot;
              Rata-rata tim: <strong>{portal.performance_rollup.average_display}</strong>
            </p>
            {portal.performance_rollup.members.length === 0 ? (
              <div className="emptyState">Belum ada snapshot skor untuk divisi ini.</div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Staff</th>
                      <th>Role Type</th>
                      <th>Skor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {portal.performance_rollup.members.map((m) => (
                      <tr key={m.staff_id}>
                        <td><Link href={`/performance/${m.staff_id}`}><NamaKaryawan nama={m.staff_nama} id={m.staff_id} /></Link></td>
                        <td>{m.role_type}</td>
                        <td>{m.score_display}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {portal.performance_rollup.members.length > 0 && <CatatanSkorAkhir />}
          </section>

          {portal.division === 'Sales' && <SalesServiceBoardSection />}

          {portal.division !== 'Sales' && (
          <>
          <section className="card">
            <div className="cardHeader">
              <h2>Klien Divisi</h2>
            </div>
            {portal.client_shortcuts.length === 0 ? (
              <div className="emptyState">Tidak ada klien ber-brief divisi ini.</div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Klien</th>
                      <th>Nama</th>
                      <th>AM</th>
                      <th>Board</th>
                    </tr>
                  </thead>
                  <tbody>
                    {portal.client_shortcuts.map((c) => (
                      <tr key={c.client_id}>
                        <td><Link href={`/clients/${c.client_id}`}>{c.client_id}</Link></td>
                        <td>{c.client_name}</td>
                        <td><NamaKaryawan nama={c.assigned_am_nama} id={c.assigned_am} /></td>
                        <td><Link href={`/clients/${c.client_id}#board`}>Client Board &rarr;</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="card">
            <div className="cardHeader">
              <h2>Antrian Block-Request</h2>
              <Link href="/tasks/block-requests" className="btn btnSecondary btnSm">
                Putuskan di Antrian Block-Request &rarr;
              </Link>
            </div>
            <p className="muted" style={{ fontSize: 12 }}>
              Read-only di sini &mdash; aksi Setujui/Tolak ada di halaman Antrian Block-Request (M12).
            </p>
            {portal.block_queue.length === 0 ? (
              <div className="emptyState">Tidak ada permintaan block yang menunggu keputusan.</div>
            ) : (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Task</th>
                      <th>Tipe</th>
                      <th>Klien</th>
                      <th>Alasan</th>
                      <th>Diajukan Oleh</th>
                      <th>Waktu</th>
                    </tr>
                  </thead>
                  <tbody>
                    {portal.block_queue.map((req) => (
                      <tr key={req.id}>
                        <td><Link href={`/tasks/${req.entity_id}`}>{req.entity_id}</Link></td>
                        <td>{req.source}</td>
                        <td>{req.client_id || '—'}</td>
                        <td>{req.reason || '—'}</td>
                        <td>{req.requested_by || '—'}</td>
                        <td>{formatDateTime(req.created_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          </>
          )}
        </>
      )}
    </div>
  );
}

// Board "Progres Layanan Klien" untuk Head Sales (keputusan 2026-11-06
// `portal-tim-progres-layanan-sales`). Read-only: satu kartu = satu Service
// dengan status APA ADANYA — data yang sama dengan seksi Services di Direktori
// Klien. Aksi (Hold/Void/penutupan) tetap di Direktori Klien → Delivery.
function SalesServiceBoardSection() {
  const [board, setBoard] = useState<SalesServiceBoard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState('');

  useEffect(() => {
    let alive = true;
    getSalesServiceBoard()
      .then((b) => { if (alive) setBoard(b); })
      .catch((err) => { if (alive) setError(errorMessage(err)); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  const needle = q.trim().toLowerCase();
  const cards = (board?.cards ?? []).filter((c) =>
    needle === '' ||
    c.client_name.toLowerCase().includes(needle) ||
    c.client_id.toLowerCase().includes(needle) ||
    c.service_name.toLowerCase().includes(needle) ||
    c.sales_nama.toLowerCase().includes(needle),
  );
  const known = new Set(board?.statuses ?? []);
  const lainnya = cards.filter((c) => !known.has(c.status));
  const columns = [...(board?.statuses ?? []), ...(lainnya.length > 0 ? ['Lainnya'] : [])];

  return (
    <section className="card">
      <div className="cardHeader">
        <h2>
          Progres Layanan Klien{' '}
          <span className="muted" style={{ fontSize: 12 }} title="Status layanan dari Direktori Klien, tidak dapat diubah di sini">🔒 read-only</span>
        </h2>
      </div>
      <p className="muted" style={{ fontSize: 12 }}>
        Status setiap layanan klien, sama dengan bagian Services di Direktori Klien. Layanan yang di-void tidak ditampilkan.
        Klik kartu untuk membuka Delivery Klien.
      </p>
      <div className="formRow">
        <div className="field">
          <label htmlFor="sales-board-q">Cari klien / layanan / sales</label>
          <input id="sales-board-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ketik nama klien, layanan, atau sales" />
        </div>
      </div>
      {loading && <p className="muted">Memuat...</p>}
      {error && <div className="alert alertError" role="alert">{error}</div>}
      {!loading && !error && cards.length === 0 && (
        <div className="emptyState">{needle ? 'Tidak ada layanan yang cocok.' : 'Belum ada layanan klien.'}</div>
      )}
      {!loading && !error && cards.length > 0 && (
        <div className="table-wrap" style={{ display: 'flex', gap: 12, padding: 12, alignItems: 'flex-start' }}>
          {columns.map((col) => {
            const colCards = col === 'Lainnya' ? lainnya : cards.filter((c) => c.status === col);
            return (
              <div key={col} style={{ flex: '0 0 240px', minWidth: 240 }}>
                <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
                  {col === 'Lainnya' ? <strong style={{ fontSize: 13 }}>Lainnya</strong> : <StatusBadge status={col} />}
                  <span className="muted" style={{ fontSize: 12 }}>{colCards.length}</span>
                </div>
                <div className="stack" style={{ gap: 8 }}>
                  {colCards.length === 0 ? (
                    <div className="muted" style={{ fontSize: 12 }}>&mdash;</div>
                  ) : (
                    colCards.map((c) => (
                      <Link
                        key={c.service_id}
                        href={`/clients/${c.client_id}#delivery`}
                        className="card"
                        style={{ display: 'block', padding: 10, fontSize: 13 }}
                      >
                        <strong>{c.client_name}</strong>
                        <div>{c.service_name}</div>
                        <div className="muted" style={{ fontSize: 12 }}>
                          {c.service_id} &middot; Sales: {c.sales_nama || '—'}
                        </div>
                        {col === 'Lainnya' && <div className="muted" style={{ fontSize: 12 }}>{c.status}</div>}
                      </Link>
                    ))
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
