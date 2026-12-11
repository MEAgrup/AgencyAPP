'use client';

/**
 * Antrean Refund (Yulianti 2026-12-06, keputusan 2026-12-11 `refund-layanan`).
 *
 * Pengajuan dari tombol Refund / Ajukan Refund di Delivery Klien masuk ke sini
 * dengan status [Menunggu Verifikasi]. Tab riwayat: [Disetujui] / [Ditolak].
 * Dipakai di halaman Finance (section paling atas) dan di /finance/refund.
 */
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { errorMessage } from '@/lib/api';
import { formatIDR } from '@/lib/money';
import StatusBadge from '@/components/StatusBadge';
import {
  STATUS_RFD_DISETUJUI,
  STATUS_RFD_DITOLAK,
  STATUS_RFD_MENUNGGU,
  listRefunds,
  tanggalDmy,
  type RefundRequest,
} from '@/lib/refund';

const TABS = [
  { status: STATUS_RFD_MENUNGGU, label: 'Menunggu Verifikasi' },
  { status: STATUS_RFD_DISETUJUI, label: 'Disetujui' },
  { status: STATUS_RFD_DITOLAK, label: 'Ditolak' },
] as const;

const STATUS_REFUND_BADGE: Record<string, string> = {
  [STATUS_RFD_MENUNGGU]: 'badge badge-amber',
  [STATUS_RFD_DISETUJUI]: 'badge badge-green',
  [STATUS_RFD_DITOLAK]: 'badge badge-red',
};

export function RefundStatusBadge({ status }: { status: string }) {
  return <span className={STATUS_REFUND_BADGE[status] ?? 'badge badge-gray'}>{status}</span>;
}

export default function AntreanRefundPanel({ judul = 'Antrean Refund' }: { judul?: string }) {
  const [tab, setTab] = useState<string>(STATUS_RFD_MENUNGGU);
  const [rows, setRows] = useState<RefundRequest[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const res = await listRefunds(tab);
      setRows(res.data);
    } catch (err) {
      setRows([]);
      setError(errorMessage(err));
    }
  }, [tab]);

  useEffect(() => {
    load();
  }, [load]);

  return (
    <section className="card" id="antrean-refund">
      <div className="cardHeader">
        <h2>
          {judul}
          {tab === STATUS_RFD_MENUNGGU && rows !== null && rows.length > 0 && ` — ${rows.length} menunggu`}
        </h2>
      </div>
      <p className="muted" style={{ fontSize: 13 }}>
        Pengajuan dari tombol <strong>Refund / Ajukan Refund</strong> di Delivery Klien masuk otomatis ke sini
        dengan status <strong>[Menunggu Verifikasi]</strong>, lalu ditinjau dan diproses tim Finance.
      </p>
      <div className="row" style={{ gap: 6, marginBottom: 10 }} role="tablist">
        {TABS.map((t) => (
          <button
            key={t.status}
            type="button"
            role="tab"
            aria-selected={tab === t.status}
            className={`btn btnSm ${tab === t.status ? 'btnPrimary' : 'btnSecondary'}`}
            onClick={() => setTab(t.status)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {error && <div className="alert alertError" role="alert">{error}</div>}
      {rows === null ? (
        <div className="muted">Memuat…</div>
      ) : rows.length === 0 ? (
        <div className="emptyState">Tidak ada pengajuan refund dengan status ini.</div>
      ) : (
        <div className="table-wrap" style={{ overflowX: 'auto' }}>
          <table className="table">
            <thead>
              <tr>
                <th>Refund</th>
                <th>Klien</th>
                <th>Layanan</th>
                <th>Status Layanan</th>
                <th>Status Refund</th>
                <th style={{ textAlign: 'right' }}>Nilai Layanan</th>
                {tab !== STATUS_RFD_MENUNGGU && <th>Diputus</th>}
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <Link href={`/finance/refund/${encodeURIComponent(r.id)}`}>{r.id}</Link>
                    <div className="muted" style={{ fontSize: 11 }}>{tanggalDmy(r.requested_at)}</div>
                  </td>
                  <td>
                    {r.client_toko ?? '—'}
                    <div className="muted" style={{ fontSize: 11 }}>
                      <Link href={`/clients/${encodeURIComponent(r.client_id)}`}>{r.client_id}</Link>
                    </div>
                  </td>
                  <td>
                    {r.service_id}
                    <div className="muted" style={{ fontSize: 11 }}>{r.service_nama}</div>
                  </td>
                  <td><StatusBadge status={r.service_status} /></td>
                  <td><RefundStatusBadge status={r.status} /></td>
                  <td style={{ textAlign: 'right' }}>{formatIDR(r.nilai_layanan)}</td>
                  {tab !== STATUS_RFD_MENUNGGU && (
                    <td style={{ fontSize: 12 }}>
                      {r.decided_by_nama ?? r.decided_by ?? '—'}
                      <div className="muted" style={{ fontSize: 11 }}>{tanggalDmy(r.decided_at)}</div>
                    </td>
                  )}
                  <td>
                    <Link
                      href={`/finance/refund/${encodeURIComponent(r.id)}`}
                      className={`btn btnSm ${tab === STATUS_RFD_MENUNGGU ? 'btnPrimary' : 'btnSecondary'}`}
                    >
                      {tab === STATUS_RFD_MENUNGGU ? 'Verifikasi' : 'Lihat'}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
